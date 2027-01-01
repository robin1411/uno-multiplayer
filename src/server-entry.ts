// UNO Multiplayer — standalone server for Render (or any Node 22.5+ host).
//
// Serves the prebuilt game client from ./public and implements the same
// action protocol the client speaks: POST /actions {action, args} ->
// {data}. Game logic is the exact engine from the Muse Space
// (src/actions.ts); this file only supplies storage: SQLite via
// node:sqlite + drizzle's sqlite-proxy driver, avatar photos as files.
//
// Render free tier note: the disk is ephemeral and the service sleeps
// when idle, so rooms/stats reset on restart or redeploy. Games in
// progress are unaffected while the service stays awake.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { Actions } from "./actions";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(ROOT, "public");
const DATA_DIR = process.env.DATA_DIR ?? join(ROOT, "data");
const BLOB_DIR = join(DATA_DIR, "blobs");
mkdirSync(BLOB_DIR, { recursive: true });

// ---------------------------------------------------------------- storage

const sqlite = new DatabaseSync(join(DATA_DIR, "uno.db"));
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    host_key TEXT NOT NULL,
    phase TEXT NOT NULL,
    is_public INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL,
    sender_key TEXT NOT NULL,
    name TEXT NOT NULL,
    avatar TEXT NOT NULL,
    avatar_key TEXT,
    text TEXT NOT NULL,
    kind TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS player_stats (
    identity_key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    avatar TEXT NOT NULL,
    avatar_key TEXT,
    wins INTEGER NOT NULL DEFAULT 0,
    games INTEGER NOT NULL DEFAULT 0,
    abandoned INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tournaments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    host_key TEXT NOT NULL,
    phase TEXT NOT NULL,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS voice_signals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_code TEXT NOT NULL,
    from_seat INTEGER NOT NULL,
    to_seat INTEGER NOT NULL,
    kind TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS player_profiles (
    identity_key TEXT PRIMARY KEY,
    public_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    avatar TEXT NOT NULL,
    avatar_key TEXT,
    last_seen_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS friendships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    requester_key TEXT NOT NULL,
    addressee_key TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_idx
    ON friendships (requester_key, addressee_key);
  CREATE TABLE IF NOT EXISTS game_invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_key TEXT NOT NULL,
    to_key TEXT NOT NULL,
    room_code TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS game_invites_to_idx
    ON game_invites (to_key, status);
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identity_key TEXT NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS push_subscriptions_identity_idx
    ON push_subscriptions (identity_key);
  CREATE TABLE IF NOT EXISTS fcm_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identity_key TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    platform TEXT NOT NULL DEFAULT 'android',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS fcm_tokens_identity_idx
    ON fcm_tokens (identity_key);
  CREATE TABLE IF NOT EXISTS server_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  -- These two were missing here while the engine already used them:
  -- private chat and the daily leaderboard errored on the live server,
  -- and finishing a round could throw after the result was saved.
  CREATE TABLE IF NOT EXISTS private_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_key TEXT NOT NULL,
    to_key TEXT NOT NULL,
    text TEXT NOT NULL,
    read_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS private_messages_pair_idx
    ON private_messages (from_key, to_key, id);
  CREATE INDEX IF NOT EXISTS private_messages_to_idx
    ON private_messages (to_key, read_at, id);
  CREATE TABLE IF NOT EXISTS daily_stats (
    identity_key TEXT NOT NULL,
    day TEXT NOT NULL,
    name TEXT NOT NULL,
    avatar TEXT NOT NULL,
    avatar_key TEXT,
    wins INTEGER NOT NULL DEFAULT 0,
    games INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (identity_key, day)
  );
  CREATE INDEX IF NOT EXISTS daily_stats_day_idx
    ON daily_stats (day, wins, points);
  CREATE TABLE IF NOT EXISTS google_accounts (
    google_sub TEXT PRIMARY KEY,
    identity_key TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    picture TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  -- Username accounts, shop wallet and XP transfers: the engine uses
  -- these but they were missing here, so getAccountConfig (and the
  -- account dialog / shop) failed with "no such table" on the live
  -- server and the game could not be entered.
  CREATE TABLE IF NOT EXISTS user_accounts (
    username_key TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    identity_key TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS player_wallet (
    identity_key TEXT PRIMARY KEY,
    xp_balance INTEGER NOT NULL DEFAULT 0,
    owned TEXT NOT NULL DEFAULT '[]',
    equipped TEXT NOT NULL DEFAULT '{}',
    tickets INTEGER NOT NULL DEFAULT 0,
    last_games INTEGER NOT NULL DEFAULT 0,
    last_wins INTEGER NOT NULL DEFAULT 0,
    daily_claim_day TEXT,
    daily_streak INTEGER NOT NULL DEFAULT 0,
    redeemed TEXT NOT NULL DEFAULT '[]',
    coins INTEGER NOT NULL DEFAULT 500,
    season_xp INTEGER NOT NULL DEFAULT 0,
    double_until INTEGER,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS xp_transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_key TEXT NOT NULL,
    to_key TEXT NOT NULL,
    amount INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tournament_trophies (
    identity_key TEXT NOT NULL,
    tournament_code TEXT NOT NULL,
    title TEXT NOT NULL,
    points INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (tournament_code, identity_key)
  );
  CREATE INDEX IF NOT EXISTS tournament_trophies_identity_idx
    ON tournament_trophies (identity_key, created_at);
  -- Poll-path indexes: without them every room/friends/voice poll
  -- scanned whole tables as rows accumulated.
  CREATE INDEX IF NOT EXISTS messages_room_idx ON messages (room_id, id);
  CREATE INDEX IF NOT EXISTS voice_signals_room_idx
    ON voice_signals (room_code, id);
  CREATE INDEX IF NOT EXISTS voice_signals_presence_idx
    ON voice_signals (room_code, kind, created_at);
  CREATE INDEX IF NOT EXISTS rooms_updated_idx ON rooms (updated_at);
  CREATE INDEX IF NOT EXISTS rooms_phase_updated_idx
    ON rooms (phase, updated_at);
  CREATE INDEX IF NOT EXISTS tournaments_updated_idx
    ON tournaments (updated_at);
  CREATE INDEX IF NOT EXISTS friendships_addressee_idx
    ON friendships (addressee_key, status);
`);
// Existing standalone DBs predate these columns.
for (const ddl of [
  "ALTER TABLE player_stats ADD COLUMN abandoned INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE player_profiles ADD COLUMN net_slow INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE player_profiles ADD COLUMN net_at INTEGER",
  "ALTER TABLE player_wallet ADD COLUMN redeemed TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE player_wallet ADD COLUMN coins INTEGER NOT NULL DEFAULT 500",
  "ALTER TABLE player_wallet ADD COLUMN season_xp INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE player_wallet ADD COLUMN double_until INTEGER",
  "ALTER TABLE player_wallet ADD COLUMN daily_claim_day TEXT",
  "ALTER TABLE player_wallet ADD COLUMN daily_streak INTEGER NOT NULL DEFAULT 0",
]) {
  try {
    sqlite.exec(ddl);
  } catch {
    /* column already exists */
  }
}

function normalizeParam(value: unknown): string | number | bigint | Uint8Array | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.getTime();
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    value instanceof Uint8Array
  )
    return value;
  return String(value);
}

const db = drizzle(async (sql, params, method) => {
  const stmt = sqlite.prepare(sql);
  const bound = params.map(normalizeParam);
  if (method === "run") {
    stmt.run(...bound);
    return { rows: [] };
  }
  stmt.setReturnArrays(true);
  const rows = stmt.all(...bound) as unknown[][];
  if (method === "get") return { rows: rows[0] ?? [] };
  return { rows };
});

const BLOB_KEY_RE = /^(avatars|voice)\/[A-Za-z0-9._-]{8,100}$/;
function blobPath(key: string): string | null {
  if (!BLOB_KEY_RE.test(key)) return null;
  return join(BLOB_DIR, key);
}

// Firebase service account for FCM (closed-app Android notifications).
// Read from the Render secret file (firebase-service-account.json,
// mounted at /etc/secrets/), an explicit credentials path, or the
// FIREBASE_SERVICE_ACCOUNT_JSON env var. The credential itself is
// never logged and never sent to clients; the game engine only gets
// the parsed object. Missing credential = FCM off, Web Push still on.
function loadFcmServiceAccount(): unknown {
  const candidates = [
    process.env.GOOGLE_APPLICATION_CREDENTIALS,
    "/etc/secrets/firebase-service-account.json",
    join(ROOT, "firebase-service-account.json"),
    join(DATA_DIR, "firebase-service-account.json"),
  ].filter((p): p is string => !!p);
  for (const path of candidates) {
    try {
      if (existsSync(path)) {
        const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
        console.log("FCM: service account loaded from secret file");
        return parsed;
      }
    } catch {
      console.error("FCM: service account file could not be parsed");
      return null;
    }
  }
  const inline = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (inline) {
    try {
      const parsed = JSON.parse(inline) as unknown;
      console.log("FCM: service account loaded from env");
      return parsed;
    } catch {
      console.error("FCM: FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON");
      return null;
    }
  }
  console.log("FCM: no service account found — Android push off");
  return null;
}
const fcmServiceAccount = loadFcmServiceAccount();

// Gmail (Google) sign-in: the public OAuth web client ID from the
// GOOGLE_CLIENT_ID env var. It is not a secret (the browser button
// needs it); the server uses it as the ID token's expected audience.
// Unset = account sign-in off, guest play unchanged. Setup steps are
// in render-deploy/README.md ("Gmail account").
const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || null;
console.log(
  googleClientId
    ? "Google sign-in: GOOGLE_CLIENT_ID set — Gmail account on"
    : "Google sign-in: no GOOGLE_CLIENT_ID — Gmail account off",
);

const ctx = {
  fcmServiceAccount,
  googleClientId,
  db: () => db,
  blobs: {
    async put(key: string, bytes: Uint8Array) {
      const path = blobPath(key);
      if (!path) throw new Error("invalid blob key");
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes);
    },
    async head(key: string) {
      const path = blobPath(key);
      if (!path || !existsSync(path)) return null;
      return { size: statSync(path).size };
    },
    async getUrl(key: string) {
      return `/blobs/${key}`;
    },
  },
  // No Muse viewer on Render: identity falls back to the browser's
  // stored client key, exactly like a guest on a share link.
  viewer: null,
  // Clients poll for room/tournament state, so push invalidation is a no-op.
  invalidateQueries: () => {},
};

// ---------------------------------------------------------------- http

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".gif": "image/gif",
  // Video GIFs: without this they went out as application/octet-stream
  // with nosniff, which some browsers refuse to play in <video>.
  ".mp4": "video/mp4",
  ".webm": "audio/webm",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
};

// APK + browser together: a bundled APK runs from its own origin
// (capacitor://localhost) and calls this server cross-origin, so every
// response carries CORS headers. The game uses no cookies or credentials —
// identity is the client key in the request body — so "*" is safe here.
const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-request-id",
  "access-control-max-age": "86400",
};

function sendJson(res: ServerResponse, status: number, body: unknown) {
  try {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
      ...CORS_HEADERS,
    });
    res.end(text);
  } catch {
    /* socket already gone (oversized body, client hung up) */
  }
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handleAction(req: IncomingMessage, res: ServerResponse) {
  let payload: { action?: unknown; args?: unknown };
  try {
    payload = JSON.parse(await readBody(req, 3_000_000)) as typeof payload;
  } catch {
    sendJson(res, 400, { error: "তথ্য ঠিকমতো আসেনি — আবার চেষ্টা করো" });
    return;
  }
  const name = typeof payload.action === "string" ? payload.action : "";
  const def = (Actions as Record<string, {
    request: { parse: (v: unknown) => unknown };
    response: { parse: (v: unknown) => unknown };
    handler: (ctx: unknown, args: unknown) => Promise<unknown>;
  }>)[name];
  if (!def) {
    sendJson(res, 404, { error: "এই কাজটা পাওয়া যায়নি" });
    return;
  }
  let args: unknown;
  try {
    args = def.request.parse(payload.args ?? {});
  } catch {
    sendJson(res, 400, { error: "তথ্য ঠিকমতো আসেনি — আবার চেষ্টা করো" });
    return;
  }
  try {
    const result = await def.handler(ctx, args);
    sendJson(res, 200, { data: def.response.parse(result) });
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    // The engine's own Bengali errors go to the player as-is; anything
    // else (crash, DB, JS TypeError) becomes a plain retry message —
    // internal error text must not leak to whoever pokes the API.
    if (message && message.length <= 300 && /[\u0980-\u09FF]/.test(message)) {
      sendJson(res, 400, { error: message });
    } else {
      console.error(`action ${name} failed:`, e);
      sendJson(res, 500, { error: "সার্ভারে সমস্যা হলো — আবার চেষ্টা করো" });
    }
  }
}

// The JS bundle is ~465KB: on BD mobile data an uncompressed first load
// is the slowest part of opening the game. Gzip text assets once and
// cache the compressed bytes (asset filenames are content-hashed).
const GZIP_EXTS = new Set([".html", ".js", ".css", ".json", ".webmanifest", ".svg"]);
const gzipCache = new Map<string, Buffer>();

function serveFile(req: IncomingMessage, res: ServerResponse, path: string, cache: string, extra: Record<string, string> = {}) {
  let body: Buffer;
  try {
    body = readFileSync(path);
  } catch {
    sendJson(res, 404, { error: "পাওয়া যায়নি" });
    return;
  }
  const ext = extname(path).toLowerCase();
  const wantsGzip =
    GZIP_EXTS.has(ext) &&
    body.length > 256 &&
    /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
  let encoding: Record<string, string> = {};
  if (wantsGzip) {
    let compressed = gzipCache.get(path);
    if (!compressed) {
      compressed = gzipSync(body, { level: 9 });
      gzipCache.set(path, compressed);
    }
    body = compressed;
    encoding = { "content-encoding": "gzip", vary: "accept-encoding" };
  }
  res.writeHead(200, {
    "content-type": MIME[ext] ?? "application/octet-stream",
    "content-length": body.length,
    "x-content-type-options": "nosniff",
    "cache-control": cache,
    ...CORS_HEADERS,
    ...extra,
    ...encoding,
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

const server = createServer((req, res) => {
  // One malformed request must never take the whole game server down:
  // GET /% used to throw in decodeURIComponent, uncaught, and kill the
  // process for every player (anyone could do it with one curl).
  try {
    handleRequest(req, res);
  } catch (e) {
    console.error("request failed:", e);
    if (!res.headersSent) sendJson(res, 500, { error: "সার্ভারে সমস্যা হলো — আবার চেষ্টা করো" });
    else res.end();
  }
});

function handleRequest(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://localhost");
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    sendJson(res, 400, { error: "ঠিকানাটা ঠিক নেই" });
    return;
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }
  if (path === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain", ...CORS_HEADERS });
    res.end("ok");
    return;
  }
  if (path === "/actions" && req.method === "POST") {
    void handleAction(req, res);
    return;
  }
  // The Muse viewer endpoint does not exist here; 404 tells the client
  // library to stop polling it.
  if (path === "/_viewer" || path.startsWith("/_viewer/")) {
    sendJson(res, 404, { error: { code: "viewer_unavailable" } });
    return;
  }
  if (path.startsWith("/blobs/")) {
    const file = blobPath(path.slice("/blobs/".length));
    if (file && existsSync(file)) {
      serveFile(req, res, file, "public, max-age=31536000, immutable", {
        "content-security-policy": "sandbox",
      });
    } else {
      sendJson(res, 404, { error: "ছবিটা পাওয়া যায়নি" });
    }
    return;
  }
  if (req.method === "GET" || req.method === "HEAD") {
    const relative = normalize(path).replace(/^(\.\.[/\\])+/, "");
    const file = join(PUBLIC_DIR, relative);
    if ((file === PUBLIC_DIR || file.startsWith(PUBLIC_DIR + "/")) && existsSync(file) && statSync(file).isFile()) {
      const cache = relative.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache";
      serveFile(req, res, file, cache);
      return;
    }
    // SPA fallback.
    serveFile(req, res, join(PUBLIC_DIR, "index.html"), "no-cache");
    return;
  }
  sendJson(res, 405, { error: "method not allowed" });
}

const port = Number(process.env.PORT ?? 10000);
server.listen(port, "0.0.0.0", () => {
  console.log(`UNO Multiplayer listening on port ${port}`);
});

// ---------------------------------------------------------- background driver
// Bot turns, departed seats and expired turn timers used to be driven
// only by a client watching the room: close every tab (or let the phone
// throttle the background tab) and the game froze mid-turn — bot quick
// play stalled, an idle player's timer never resolved, bot-vs-bot
// tournament matches never advanced. The standalone server now drives
// them itself. Every drive is guarded server-side by event sequence +
// optimistic concurrency, so racing a watching client is harmless.
type ActionDef = {
  handler: (ctx: unknown, args: unknown) => Promise<unknown>;
};
const actionDefs = Actions as unknown as Record<string, ActionDef>;
const DRIVER_KEY = "server-driver-0001";
let driving = false;
async function driveGames() {
  if (driving) return;
  driving = true;
  try {
    const roomRows = sqlite
      .prepare("SELECT code, state FROM rooms WHERE phase = 'playing' LIMIT 50")
      .all() as { code: string; state: string }[];
    for (const row of roomRows) {
      try {
        const state = JSON.parse(row.state) as {
          phase?: string;
          turn?: number;
          eventSeq?: number;
          turnDeadline?: number | null;
          players?: { isBot?: boolean; left?: boolean }[];
        };
        if (state.phase !== "playing" || !Array.isArray(state.players)) continue;
        const current = state.players[state.turn ?? -1];
        if (!current) continue;
        if (current.isBot || current.left) {
          await actionDefs.advanceBot?.handler(ctx, {
            clientKey: DRIVER_KEY,
            code: row.code,
            eventSeq: state.eventSeq ?? 0,
          });
        } else if (
          state.turnDeadline !== null &&
          state.turnDeadline !== undefined &&
          Date.now() > state.turnDeadline + 400
        ) {
          await actionDefs.timeoutTurn?.handler(ctx, {
            clientKey: DRIVER_KEY,
            code: row.code,
            eventSeq: state.eventSeq ?? 0,
          });
        }
      } catch {
        /* one bad room must not stop the driver; next tick retries */
      }
    }
    // Polling a tournament is what advances bot-vs-bot matches and the
    // anti-stall timeouts — do it here so brackets move unwatched.
    const tRows = sqlite
      .prepare("SELECT code FROM tournaments WHERE phase = 'playing' LIMIT 20")
      .all() as { code: string }[];
    for (const row of tRows) {
      try {
        await actionDefs.getTournament?.handler(ctx, {
          clientKey: DRIVER_KEY,
          code: row.code,
        });
      } catch {
        /* next tick retries */
      }
    }
  } catch {
    /* driver is best-effort; clients still drive their own rooms */
  } finally {
    driving = false;
  }
}
setInterval(() => void driveGames(), 2500);
