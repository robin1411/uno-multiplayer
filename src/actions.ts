// UNO Multiplayer — server-authoritative game engine.
// Hands and the deck stay on the server; clients receive their own hand
// plus public table state. The one exception: a player may grant
// permission for already-placed (finished, watch-only) players to see
// their hand while the rest play on — see shareHandWithPlaced.

import { defineAction, z, type ActionsModule, type Ctx } from "./space-sdk-shim";
import { and, count, desc, eq, gt, inArray, like, lt, ne, not, or, sql } from "drizzle-orm";
import * as schema from "./schema";

// ---------------------------------------------------------------- types

type Color = "R" | "Y" | "G" | "B";
interface Card {
  id: string;
  c: Color | "W";
  v: string; // 0-9, S skip, R reverse, D draw2, W wild, W4 wild draw4
}
interface Player {
  key: string;
  name: string;
  avatar: string;
  avatarKey: string | null; // uploaded photo blob key; emoji avatar is the fallback
  isBot: boolean;
  left: boolean;
  hand: Card[];
  score: number;
  wins: number;
  unoArmed: boolean;
  // Finishing place this round (1 = first out). A placed player is
  // watch-only: their seat is skipped and the rest keep playing for
  // 2nd/3rd/4th. Null while still in the round.
  place: number | null;
  // Points earned this round, awarded at placement time from the hands
  // still in play then (1st scores off everyone, 2nd off 3rd/4th, …).
  roundPoints: number;
  // True once the player has already gone down to 1 card this round.
  // With the unoPenaltyOnce rule on, the UNO call (and its penalty) only
  // applies that first time; after that, playing down to 1 card again
  // needs no call and no penalty. Rule off: the call is due every time.
  unoSettled: boolean;
  // Permission this player granted: while they are still playing, players
  // who already finished (placed 1st/2nd/… and now only watch) may see
  // this hand face-up. Default off; only the player themselves can turn
  // it on, and they can revoke it any time. Spectators never get it.
  shareHandWithPlaced: boolean;
}
interface Spectator {
  key: string;
  name: string;
  avatar: string;
  avatarKey: string | null;
}
interface Settings {
  cardsPerPlayer: number;
  maxPlayers: number;
  timerSec: number;
  stacking: boolean;
  isPublic: boolean;
  drawUntilPlayable: boolean;
  unoPenalty: boolean; // forget UNO at 2 cards -> penalty back to 3 cards
  unoPenaltyOnce: boolean; // on: that duty/penalty is first time per round only; off: every 2 -> 1
  forcePlay: boolean; // playable card in hand -> must play, cannot draw
  wildFourStrict: boolean; // Wild +4 only when no card of the current color
  botLevel: number; // 1 easy, 2 normal, 3 hard
  targetScore: number; // 0 = endless rounds
}
interface LogEntry {
  id: number;
  text: string;
  kind: string;
  at: number;
}
interface GameEvent {
  id: number;
  kind: string;
  text: string;
  seat: number;
  card: Card | null;
  at: number;
}
interface GameState {
  phase: "lobby" | "playing" | "finished";
  settings: Settings;
  players: Player[];
  spectators: Spectator[];
  deck: Card[];
  discard: Card[];
  currentColor: Color;
  turn: number;
  direction: 1 | -1;
  pendingDraw: number;
  pendingKind: "D" | "W4" | null; // which penalty is pending: +2 stacks only on +2, +4 only on +4
  hasDrawn: boolean;
  drawnCardId: string | null;
  winnerSeat: number | null;
  roundScore: number;
  round: number;
  turnDeadline: number | null;
  eventSeq: number;
  lastEvent: GameEvent | null;
  log: LogEntry[];
  statsRecordedRound: number;
  matchWinnerSeat: number | null;
  chatSeq: number; // legacy: server messages no longer go to chat; kept for old room JSON
  // Set when this room is a tournament match (1v1, single round decides).
  // entered tracks which seats have actually opened the match table: the
  // turn timer only starts once both players are at the table, so nobody
  // loses turns (or draws timeout cards) before they even enter.
  tournament: {
    code: string;
    matchId: string;
    entrants: number[];
    entered?: boolean[];
    createdAt?: number;
    // +2/+4 cards played per seat this game (tournament MVP race).
    power?: number[];
  } | null;
  tournamentRecorded: boolean;
  // Seats that voted for a rematch after the round finished. A majority
  // of the human players still at the table starts the next round.
  rematchVotes: number[];
  // Identity keys the host removed from this room. Without this a removed
  // player just rejoined by code a second later (left flag cleared on
  // join) and the kick did nothing.
  removedKeys: string[];
}

const COLORS: Color[] = ["R", "Y", "G", "B"];
const COLOR_BN: Record<Color, string> = { R: "লাল", Y: "হলুদ", G: "সবুজ", B: "নীল" };
const BOT_NAMES = ["রোবো রানা", "কার্ড কিং", "ঝটপট জসিম", "টার্বো টুনি", "ম্যাজিক মনা", "স্পিডি সুমন"];
const BOT_AVATARS = ["🤖", "👑", "🦊", "🐼", "🦁", "🐸"];
const REACTIONS = ["😂", "😱", "🔥", "👏", "😎", "🤯", "💀", "❤️", "👍", "🎉"];
// Spectators get their own extra emoji tray on top of the player set —
// watching-the-show faces (popcorn, peeking, gasping) that only make
// sense from the gallery. The server accepts the union from anyone in
// the room; the client only offers the extra set to spectators (and to
// placed players who are now just watching).
const SPECTATOR_REACTIONS = ["👀", "🍿", "🙌", "🫣", "🤣", "😬", "🥳", "😮"];
const ALL_REACTIONS = [...REACTIONS, ...SPECTATOR_REACTIONS];
// Voice-message effects: chosen by the sender before recording, stored
// with the message, and applied by every listener's player at playback
// (pitch/ring-modulation/echo in WebAudio), so the stored audio itself
// stays the original recording.
const VOICE_EFFECTS = ["normal", "chipmunk", "deep", "robot", "echo"] as const;
type VoiceEffect = (typeof VOICE_EFFECTS)[number];
// Built-in animated GIF stickers shipped with the client; chat messages of
// kind "gif" carry one of these ids as their text.
const GIF_IDS = [
  "plus4", "uno", "haha", "oops", "win", "hurry",
  "wait", "skip", "reverse", "tea", "luck", "fire",
  "dhora", "kanna", "boss", "ghum", "maf", "palao",
  "noob", "josh", "bhoy", "sesh", "chup", "kopal",
  // Facebook-style looping video GIFs (mp4 in the client bundle).
  "vlaugh", "vshock", "vwin", "vangry",
  "vlose", "vsleep", "vlove", "vfire", "vdarun", "vcry",
  // Second sticker pack, same Bengali text-sticker style.
  "dhakka", "ultapalta", "bapre", "sera", "ahare", "rag",
  "moja", "champion", "boka", "tali", "wow", "thanda",
] as const;
// ---------------------------------------------------------------- profile level
// XP comes only from real finished rounds: wins, games played and points.
const LEVEL_TITLES: [number, string][] = [
  [1, "নতুন খেলোয়াড়"],
  [3, "কার্ড শিকারি"],
  [5, "টেবিলের যোদ্ধা"],
  [8, "UNO মাস্টার"],
  [12, "কার্ড সম্রাট"],
  [18, "কিংবদন্তি"],
];
function levelInfo(wins: number, games: number, points: number) {
  const xp = wins * 250 + games * 60 + points * 2;
  let level = 1;
  let floor = 0;
  let span = 100;
  while (xp >= floor + span && level < 99) {
    floor += span;
    level += 1;
    span = Math.round(100 * Math.pow(level, 1.35));
  }
  const title = [...LEVEL_TITLES].reverse().find(([min]) => level >= min)?.[1] ?? "নতুন খেলোয়াড়";
  return {
    xp,
    level,
    title,
    intoLevel: xp - floor,
    nextLevelXp: span,
    progress: Math.min(1, (xp - floor) / span),
  };
}
const levelSchema = z.object({
  xp: z.number(),
  level: z.number(),
  title: z.string(),
  intoLevel: z.number(),
  nextLevelXp: z.number(),
  progress: z.number(),
});

// A player's lifetime record, public to everyone at the table: opponents
// can open it from a seat and see wins / matches / points / level before
// and during a game. Identity keys never leave the server — only these
// numbers, keyed by seat in the room view.
const publicStatsSchema = z.object({
  wins: z.number(),
  games: z.number(),
  abandoned: z.number(),
  points: z.number(),
  level: levelSchema,
});
type PublicStats = z.infer<typeof publicStatsSchema>;

function publicStats(
  row: { wins: number; games: number; abandoned: number; points: number } | undefined,
): PublicStats {
  const wins = row?.wins ?? 0;
  const games = row?.games ?? 0;
  const points = row?.points ?? 0;
  return {
    wins,
    games,
    abandoned: row?.abandoned ?? 0,
    points,
    level: levelInfo(wins, games, points),
  };
}

// ---------------------------------------------------------------- identity

function identityKey(ctx: Ctx, clientKey: string): string {
  const v = ctx.viewer;
  if (v?.source === "peer") return `peer:${v.museId}`;
  if (v?.source === "local") {
    if (v.onBehalfOf) return `peer:${v.onBehalfOf.museId}`;
    if (v.isOwner) return `owner:${v.ownerUserId}`;
  }
  return `guest:${clientKey}`;
}

// Mandatory account on the standalone site/app: guest identities may
// only play once a username or Gmail account is linked. Muse
// identities (Space preview, owner/peer) are exempt — that is the
// server-verifiable Space context.
async function requireAccount(ctx: Ctx, clientKey: string): Promise<void> {
  // Muse identities (Space owner/peer) are exempt below via the
  // non-guest identity; guest identities need a linked account.
  const me = identityKey(ctx, clientKey);
  if (!me.startsWith("guest:")) return;
  const db = ctx.db<typeof schema>();
  const user = (
    await db
      .select({ k: schema.userAccounts.identityKey })
      .from(schema.userAccounts)
      .where(eq(schema.userAccounts.identityKey, me))
      .limit(1)
  )[0];
  if (user) return;
  const google = (
    await db
      .select({ k: schema.googleAccounts.identityKey })
      .from(schema.googleAccounts)
      .where(eq(schema.googleAccounts.identityKey, me))
      .limit(1)
  )[0];
  if (google) return;
  throw new Error("খেলতে আগে account খোলো বা sign in করো");
}


// ------------------------------------------------------------ XP store
const STORE_ITEMS: Array<{
  id: string;
  name: string;
  price: number;
  slot: string;
  kind: "own" | "use";
}> = [
  { id: "card-skin-gold", name: "Premium card skin — সোনালি", price: 800, slot: "cardSkin", kind: "own" },
  { id: "voice-premium", name: "Premium voice effect", price: 600, slot: "voice", kind: "own" },
  { id: "avatar-frame-diamond", name: "Avatar frame — হীরা", price: 700, slot: "frame", kind: "own" },
  { id: "board-theme-neon", name: "Board theme — Neon", price: 650, slot: "board", kind: "own" },
  { id: "win-effect-fireworks", name: "Win effect — Fireworks", price: 500, slot: "winEffect", kind: "own" },
  { id: "name-color-gold", name: "নামের রঙ — সোনালি", price: 400, slot: "nameColor", kind: "own" },
  { id: "gif-pack-premium", name: "Premium GIF pack", price: 450, slot: "gifPack", kind: "own" },
  { id: "title-card-king", name: "Title — কার্ডের রাজা", price: 550, slot: "title", kind: "own" },
  { id: "sound-pack-premium", name: "Card sound pack", price: 350, slot: "sound", kind: "own" },
  { id: "emoji-pack-premium", name: "Premium emoji pack", price: 300, slot: "emojiPack", kind: "own" },
  { id: "profile-bg-galaxy", name: "Profile background — Galaxy", price: 600, slot: "profileBg", kind: "own" },
  { id: "tournament-ticket", name: "Tournament ticket", price: 200, slot: "ticket", kind: "use" },
  { id: "double-xp", name: "Double XP — 24 ঘণ্টা", price: 300, slot: "boost", kind: "use" },
  { id: "lucky-draw", name: "Lucky draw", price: 50, slot: "draw", kind: "use" },
  { id: "pet-dragon", name: "Pet — ছোট ড্রাগন", price: 900, slot: "pet", kind: "own" },
  { id: "season-pass", name: "Season pass — daily 300 XP", price: 1000, slot: "pass", kind: "own" },
  { id: "custom-card-design", name: "নিজের card design", price: 1000, slot: "cardSkin", kind: "own" },
  { id: "voice-taunt-pack", name: "Voice taunt pack", price: 500, slot: "taunt", kind: "own" },
  { id: "animated-avatar", name: "Animated avatar", price: 750, slot: "avatarAnim", kind: "own" },
  { id: "room-decoration", name: "Room decoration", price: 550, slot: "roomDeco", kind: "own" },
  { id: "plus4-effect-fire", name: "Special +4 effect — আগুন", price: 650, slot: "plus4", kind: "own" },
  { id: "vip-badge", name: "VIP badge", price: 1200, slot: "badge", kind: "own" },
  { id: "gift-pack", name: "Gift pack — বন্ধুকে gift", price: 250, slot: "gift", kind: "own" },
  { id: "mystery-box", name: "Mystery box", price: 300, slot: "box", kind: "use" },
];


// Sub-items inside each store category (card skins 50, voice
// effects 10, pets 42, and options for every other category).
const SUB_GROUPS: Array<[string, string, number, number, string]> = [
  // [idPrefix, namePrefix, count, basePrice, slot]
  ["card-skin", "Card skin", 42, 200, "cardSkin"],
  ["voice-fx", "Voice effect", 10, 150, "voice"],
  ["pet", "Pet", 42, 450, "pet"],
  ["frame", "Avatar frame", 10, 250, "frame"],
  ["board", "Board theme", 10, 400, "board"],
  ["win-fx", "Win effect", 8, 350, "winEffect"],
  ["name-color", "নামের রঙ", 10, 180, "nameColor"],
  ["gif-pack", "GIF pack", 36, 300, "gifPack"],
  ["title", "Title", 10, 220, "title"],
  ["sound-pack", "Sound pack", 8, 160, "sound"],
  ["emoji-pack", "Emoji pack", 48, 140, "emojiPack"],
  ["profile-bg", "Profile background", 24, 320, "profileBg"],
  ["taunt", "Voice taunt", 8, 120, "taunt"],
  ["anim-avatar", "Animated avatar", 8, 500, "avatarAnim"],
  ["room-deco", "Room decoration", 8, 380, "roomDeco"],
  ["plus4-fx", "+4 effect", 8, 420, "plus4"],
  ["vip", "VIP badge", 5, 1000, "badge"],
  ["gift", "Gift pack", 6, 150, "gift"],
  ["custom-card", "নিজের card design", 10, 500, "cardSkin"],
];
// ১২টা প্রিমিয়াম স্কিন (card-skin-31..42) — high price, Store V2-এর
// PREMIUM_SKINS_12 দামের সঙ্গে মিলিয়ে।
const PREMIUM_SKIN_PRICES = [15000, 14000, 12000, 11000, 10000, 12000, 9000, 13000, 10000, 8000, 11000, 14000];
for (const [prefix, name, count, base, slot] of SUB_GROUPS) {
  for (let i = 1; i <= count; i++) {
    STORE_ITEMS.push({
      id: `${prefix}-${String(i).padStart(2, "0")}`,
      name: `${name} ${i}`,
      price: prefix === "card-skin" && i > 30 ? PREMIUM_SKIN_PRICES[i - 31]! : prefix === "card-skin" ? base + (i - 1) * 45 : base + (i - 1) * Math.round(base * 0.45),
      slot,
      kind: "own",
    });
  }
}

type Wallet = {
  identityKey: string;
  balance: number;
  owned: string[];
  equipped: Record<string, string>;
  tickets: number;
  lastGames: number;
  lastWins: number;
  dailyClaimDay: string | null;
  dailyStreak: number;
  redeemed: string[];
  coins: number;
  seasonXp: number;
  doubleUntil: Date | null;
  granted: number;
};

function xpDhakaDay(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(d);
}

// Daily login reward: 7-day streak calendar on the Store page.
// Claiming on consecutive Dhaka days advances the streak; a missed
// day restarts at Day 1; after Day 7 the cycle repeats.
const DAILY_REWARDS = [
  { xp: 100, coins: 50, tickets: 0 },
  { xp: 150, coins: 75, tickets: 0 },
  { xp: 200, coins: 100, tickets: 0 },
  { xp: 250, coins: 150, tickets: 0 },
  { xp: 300, coins: 200, tickets: 1 },
  { xp: 400, coins: 300, tickets: 0 },
  { xp: 600, coins: 500, tickets: 2 },
];
function dailyRewardState(w: Wallet) {
  const today = xpDhakaDay(new Date());
  const yesterday = xpDhakaDay(new Date(Date.now() - 86400000));
  const claimedToday = w.dailyClaimDay === today;
  const nextStreak = claimedToday
    ? Math.max(1, w.dailyStreak)
    : w.dailyClaimDay === yesterday
      ? (w.dailyStreak % 7) + 1
      : 1;
  return {
    today,
    claimedToday,
    streak: w.dailyStreak,
    nextStreak,
    reward: DAILY_REWARDS[nextStreak - 1]!,
  };
}

async function loadWallet(ctx: Ctx, me: string): Promise<Wallet> {
  const db = ctx.db<typeof schema>();
  const row = (
    await db
      .select()
      .from(schema.playerWallet)
      .where(eq(schema.playerWallet.identityKey, me))
      .limit(1)
  )[0];
  const stats = (
    await db
      .select()
      .from(schema.playerStats)
      .where(eq(schema.playerStats.identityKey, me))
      .limit(1)
  )[0];
  const games = stats?.games ?? 0;
  const wins = stats?.wins ?? 0;
  const w: Wallet = row
    ? {
        identityKey: me,
        balance: row.xpBalance,
        owned: JSON.parse(row.owned) as string[],
        equipped: JSON.parse(row.equipped) as Record<string, string>,
        tickets: row.tickets,
        lastGames: row.lastGames,
        lastWins: row.lastWins,
        dailyClaimDay: row.dailyClaimDay,
        dailyStreak: row.dailyStreak ?? 0,
        redeemed: JSON.parse(row.redeemed || "[]") as string[],
        coins: row.coins ?? 500,
        seasonXp: row.seasonXp ?? 0,
        doubleUntil: row.doubleUntil,
        granted: 0,
      }
    : {
        identityKey: me,
        balance: 200,
        owned: [],
        equipped: {},
        tickets: 0,
        lastGames: 0,
        lastWins: 0,
        dailyClaimDay: null,
        dailyStreak: 0,
        redeemed: [],
        coins: 500,
        seasonXp: 0,
        doubleUntil: null,
        granted: 200,
      };
  // Easy earning: 30 XP per game, 80 per win since last visit.
  const newGames = Math.max(0, games - w.lastGames);
  const newWins = Math.max(0, wins - w.lastWins);
  if (newGames > 0 || newWins > 0) {
    let grant = newGames * 30 + newWins * 80;
    if (w.doubleUntil && w.doubleUntil.getTime() > Date.now()) grant *= 2;
    w.balance += grant;
    w.coins += newGames * 20 + newWins * 50;
    w.seasonXp += newGames * 10 + newWins * 25;
    w.granted += grant;
    w.lastGames = games;
    w.lastWins = wins;
  }
  await saveWallet(ctx, w);
  return w;
}

async function saveWallet(ctx: Ctx, w: Wallet): Promise<void> {
  const db = ctx.db<typeof schema>();
  const values = {
    identityKey: w.identityKey,
    xpBalance: w.balance,
    owned: JSON.stringify(w.owned),
    equipped: JSON.stringify(w.equipped),
    tickets: w.tickets,
    lastGames: w.lastGames,
    lastWins: w.lastWins,
    dailyClaimDay: w.dailyClaimDay,
    dailyStreak: w.dailyStreak,
    redeemed: JSON.stringify(w.redeemed),
    coins: w.coins,
    seasonXp: w.seasonXp,
    doubleUntil: w.doubleUntil,
    updatedAt: new Date(),
  };
  await db
    .insert(schema.playerWallet)
    .values(values)
    .onConflictDoUpdate({
      target: schema.playerWallet.identityKey,
      set: values,
    });
}

function walletView(w: Wallet) {
  return {
    balance: w.balance,
    owned: w.owned,
    equipped: w.equipped,
    tickets: w.tickets,
    dailyClaimed: dailyRewardState(w).claimedToday,
    dailyStreak: w.dailyStreak,
    dailyNextStreak: dailyRewardState(w).nextStreak,
    doubleActive: Boolean(w.doubleUntil && w.doubleUntil.getTime() > Date.now()),
    granted: w.granted,
    coins: w.coins,
    seasonXp: w.seasonXp,
    claimedTiers: w.redeemed.filter((r) => r.startsWith("tier:")),
  };
}

// ---------------------------------------------------------------- avatars

const AVATAR_KEY_RE = /^avatars\/[A-Za-z0-9._-]{8,100}$/;

async function validAvatarKey(ctx: Ctx, key: string | null | undefined): Promise<string | null> {
  if (!key || !AVATAR_KEY_RE.test(key)) return null;
  try {
    const head = await ctx.blobs.head(key);
    return head ? key : null;
  } catch {
    return null;
  }
}

async function avatarUrls(
  ctx: Ctx,
  keys: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const unique = [...new Set(keys.filter((k): k is string => !!k))];
  const map = new Map<string, string>();
  await Promise.all(
    unique.map(async (key) => {
      try {
        map.set(key, await ctx.blobs.getUrl(key));
      } catch {
        /* photo missing — emoji fallback renders instead */
      }
    }),
  );
  return map;
}

// ---------------------------------------------------------------- engine

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i] as T;
    a[i] = a[j] as T;
    a[j] = t;
  }
  return a;
}

function buildDeck(round: number, copies = 1): Card[] {
  const cards: Card[] = [];
  let n = 0;
  const push = (c: Card["c"], v: string) => cards.push({ id: `${round}-${n++}`, c, v });
  // Big hands (25 cards × 4 players = 100 of a 108-card deck) would leave
  // almost no draw pile, so those rounds shuffle two decks together.
  for (let copy = 0; copy < copies; copy++) {
    for (const c of COLORS) {
      push(c, "0");
      for (let d = 1; d <= 9; d++) {
        push(c, String(d));
        push(c, String(d));
      }
      for (const v of ["S", "R", "D"]) {
        push(c, v);
        push(c, v);
      }
    }
    for (let i = 0; i < 4; i++) push("W", "W");
    for (let i = 0; i < 4; i++) push("W", "W4");
  }
  return shuffle(cards);
}

function cardPoints(card: Card): number {
  if (card.v === "W" || card.v === "W4") return 50;
  if (card.v === "S" || card.v === "R" || card.v === "D") return 20;
  return Number(card.v) || 0;
}

function cardLabel(card: Card): string {
  if (card.v === "W") return "Wild";
  if (card.v === "W4") return "Wild +4";
  const name =
    card.v === "S" ? "Skip" : card.v === "R" ? "Reverse" : card.v === "D" ? "+2" : card.v;
  return `${COLOR_BN[card.c as Color]} ${name}`;
}

function topCard(state: GameState): Card | null {
  return state.discard[state.discard.length - 1] ?? null;
}

function canPlay(state: GameState, card: Card, hand?: Card[]): boolean {
  if (state.pendingDraw > 0) {
    if (!state.settings.stacking) return false;
    // Same-card stacking only: a +2 can be countered only by another +2
    // (Wild +4 does NOT counter +2), and a +4 only by another +4.
    // Legacy rooms saved before pendingKind existed: derive the kind from
    // the top discard card — never allow both kinds.
    const top = topCard(state);
    const kind =
      state.pendingKind ?? (top && (top.v === "D" || top.v === "W4") ? top.v : null);
    return kind !== null && card.v === kind;
  }
  if (state.hasDrawn && state.drawnCardId && card.id !== state.drawnCardId) return false;
  // Wild +4 strict rule: not playable while holding a current-color card
  // (stacking a +4 on a +4 above is exempt).
  if (
    card.v === "W4" &&
    state.settings.wildFourStrict &&
    hand?.some((c) => c.id !== card.id && c.c === state.currentColor)
  )
    return false;
  if (card.c === "W") return true;
  if (card.c === state.currentColor) return true;
  const top = topCard(state);
  return top !== null && top.v === card.v;
}

// A room that started with no bots (friend room, human tournament match)
// never gains one: a departed seat is skipped, not bot-driven. Only rooms
// created with bots (quick play) let a bot take over a departed seat.
function humanOnlyRoom(state: GameState): boolean {
  return !state.players.some((p) => p.isBot);
}

function botControlled(state: GameState, p: Player): boolean {
  return p.isBot || (p.left && !humanOnlyRoom(state));
}

function emit(state: GameState, kind: string, text: string, seat: number, card: Card | null) {
  state.eventSeq += 1;
  state.lastEvent = { id: state.eventSeq, kind, text, seat, card, at: Date.now() };
  state.log.push({ id: state.eventSeq, text, kind, at: Date.now() });
  if (state.log.length > 40) state.log = state.log.slice(-40);
}

function setDeadline(state: GameState) {
  state.turnDeadline =
    state.settings.timerSec > 0 && state.phase === "playing"
      ? Date.now() + state.settings.timerSec * 1000
      : null;
}

// Players still in the round: not yet placed. A placed (finished)
// player only watches — turns, skips and penalties pass over their seat.
function unplacedSeats(state: GameState): number[] {
  return state.players
    .map((p, seat) => ({ p, seat }))
    .filter(({ p }) => p.place === null)
    .map(({ seat }) => seat);
}

function seatAfter(state: GameState, from: number, steps: number): number {
  const n = state.players.length;
  if (n === 0) return from;
  let seat = from;
  let remaining = steps;
  let guard = 0;
  while (remaining > 0 && guard++ < n * (steps + 2)) {
    seat = (((seat + state.direction) % n) + n) % n;
    if (state.players[seat]?.place === null) remaining -= 1;
  }
  return seat;
}

function advance(state: GameState, steps: number) {
  state.turn = seatAfter(state, state.turn, steps);
  state.hasDrawn = false;
  state.drawnCardId = null;
  // unoArmed survives turn changes: pressing UNO at 2 cards stays valid
  // until the hand size changes (drawing clears it).
  setDeadline(state);
}

function drawCards(state: GameState, player: Player, count: number): Card[] {
  const drawn: Card[] = [];
  for (let i = 0; i < count; i++) {
    if (state.deck.length === 0) {
      const top = state.discard.pop();
      state.deck = shuffle(state.discard);
      state.discard = top ? [top] : [];
    }
    const card = state.deck.pop();
    if (!card) break;
    player.hand.push(card);
    drawn.push(card);
  }
  return drawn;
}

const PLACE_BN = ["", "১ম", "২য়", "৩য়", "৪র্থ"];

// Record a finishing place. Points come from the hands still in play
// at this moment: 1st scores off everyone else, 2nd off those still
// playing for 3rd/4th, and so on. The placed player then only watches.
function placePlayer(state: GameState, seat: number, awardPoints = true): number {
  const player = state.players[seat];
  if (!player) return 0;
  if (player.place !== null) return player.place;
  const place = state.players.filter((p) => p.place !== null).length + 1;
  player.place = place;
  if (awardPoints) {
    let points = 0;
    state.players.forEach((p, i) => {
      if (i !== seat && p.place === null)
        points += p.hand.reduce((sum, c) => sum + cardPoints(c), 0);
    });
    player.roundPoints += points;
    player.score += points;
  }
  if (place === 1) player.wins += 1;
  return place;
}

// The round ends only when every seat has a place: 1st finished first
// and watched, the rest played on for 2nd/3rd/4th. A forced winner
// (tournament forfeit) takes 1st; anyone still unplaced is ranked by
// the points left in hand, fewest first.
function finishRound(state: GameState, forcedWinnerSeat?: number) {
  if (forcedWinnerSeat !== undefined) placePlayer(state, forcedWinnerSeat);
  const remaining = unplacedSeats(state).sort((a, b) => {
    const handPoints = (seat: number) =>
      (state.players[seat]?.hand ?? []).reduce((sum, c) => sum + cardPoints(c), 0);
    return handPoints(a) - handPoints(b);
  });
  for (const seat of remaining) placePlayer(state, seat, false);
  const winnerSeat = state.players.findIndex((p) => p.place === 1);
  const winner = winnerSeat >= 0 ? state.players[winnerSeat] : undefined;
  state.winnerSeat = winnerSeat >= 0 ? winnerSeat : null;
  state.roundScore = winner?.roundPoints ?? 0;
  state.phase = "finished";
  state.turnDeadline = null;
  state.pendingDraw = 0;
  state.pendingKind = null;
  if (!winner) return;
  if (state.settings.targetScore > 0) {
    const contenders = state.players
      .map((p, seat) => ({ p, seat }))
      .filter(({ p }) => p.score >= state.settings.targetScore)
      .sort(
        (a, b) =>
          b.p.score - a.p.score || (a.p.place ?? 99) - (b.p.place ?? 99),
      );
    const champion = contenders[0];
    if (champion) {
      state.matchWinnerSeat = champion.seat;
      emit(
        state,
        "match-win",
        `${champion.p.name} পুরো ম্যাচ জিতেছে! (${champion.p.score} পয়েন্ট)`,
        champion.seat,
        null,
      );
      return;
    }
  }
  if (state.players.length > 2) {
    const ranking = [...state.players]
      .sort((a, b) => (a.place ?? 99) - (b.place ?? 99))
      .map((p) => `${PLACE_BN[p.place ?? 0] ?? p.place} ${p.name}`)
      .join(" · ");
    emit(state, "win", `রাউন্ড শেষ! ${ranking}`, winnerSeat, null);
  } else {
    emit(
      state,
      "win",
      `${winner.name} জিতেছে! +${winner.roundPoints} পয়েন্ট`,
      winnerSeat,
      null,
    );
  }
}

function applyPlay(
  state: GameState,
  seat: number,
  card: Card,
  chosenColor: Color | null,
  unoCalled: boolean,
) {
  const player = state.players[seat];
  if (!player) return;
  player.hand = player.hand.filter((c) => c.id !== card.id);
  if (state.tournament && (card.v === "D" || card.v === "W4")) {
    state.tournament.power ??= [0, 0];
    state.tournament.power[seat] = (state.tournament.power[seat] ?? 0) + 1;
  }
  state.discard.push(card);
  state.currentColor = card.c === "W" ? (chosenColor ?? "R") : card.c;
  state.hasDrawn = false;
  state.drawnCardId = null;

  const colorNote = card.c === "W" ? ` → ${COLOR_BN[state.currentColor]}` : "";
  emit(state, "play", `${player.name} খেলল ${cardLabel(card)}${colorNote}`, seat, card);

  // UNO penalty: at 2 cards the player must press the UNO button before
  // playing one away. Forgot? Penalty cards take the hand back to 3 total.
  // With the unoPenaltyOnce rule on, this duty applies only the FIRST time
  // a player reaches 1 card in a round: once settled (called or
  // penalized), going down to 1 card again later in the same round needs
  // no call and draws no penalty. Rule off: the call (and penalty) is due
  // every time the hand goes 2 -> 1.
  if (player.hand.length === 1) {
    const firstTimeThisRound = !player.unoSettled;
    player.unoSettled = true;
    if (!firstTimeThisRound && state.settings.unoPenaltyOnce) {
      // Already settled this round and the once-only rule is on: no call
      // needed, no penalty — even if the button was somehow pressed.
    } else if (player.unoArmed) {
      // Already announced when the button was pressed — no duplicate.
    } else if (unoCalled) {
      emit(state, "uno", `${player.name}: UNO!`, seat, null);
    } else if (!state.settings.unoPenalty) {
      // UNO penalty rule is off in this room — no penalty cards.
    } else {
      drawCards(state, player, 2);
      emit(
        state,
        "uno-penalty",
        `${player.name} UNO বাটন চাপেনি! পেনাল্টি +২ কার্ড — এখন মোট ${player.hand.length} কার্ড`,
        seat,
        null,
      );
    }
  }
  player.unoArmed = false;

  const nextSeat = seatAfter(state, seat, 1);

  if (player.hand.length === 0) {
    // Finished: take the next place and become watch-only. With 3-4
    // players the rest keep playing for the remaining places — the
    // round ends only when one player is left, who takes last place.
    const stillPlaying = unplacedSeats(state).filter((s2) => s2 !== seat);
    if (stillPlaying.length <= 1) {
      // Last-card draw penalties land before scoring — including any
      // penalty already stacked against this player: finishing with a
      // +2 on top of a pending +4 stack means the victim draws the
      // whole stack (6), not just the last card's 2.
      if (card.v === "D" || card.v === "W4") {
        const victim = state.players[nextSeat];
        if (victim)
          drawCards(state, victim, state.pendingDraw + (card.v === "D" ? 2 : 4));
      }
      placePlayer(state, seat);
      finishRound(state);
      return;
    }
    const place = placePlayer(state, seat);
    emit(
      state,
      place === 1 ? "win" : "place",
      place === 1
        ? `🏆 ${player.name} ১ম হয়েছে! +${player.roundPoints} পয়েন্ট — এখন শুধু দেখবে, বাকিরা ২য়/৩য়/৪র্থ-এর জন্য খেলবে`
        : `${player.name} ${PLACE_BN[place] ?? place} হয়েছে! +${player.roundPoints} পয়েন্ট — এখন শুধু দেখবে`,
      seat,
      null,
    );
    // The finishing card's effect still lands on the players left in:
    // skip/reverse/+2/+4 all apply, passing over placed seats.
    switch (card.v) {
      case "S": {
        const skipped = state.players[nextSeat];
        emit(state, "skip", `⊘ ${skipped?.name ?? ""} বাদ পড়ল!`, nextSeat, null);
        advance(state, 2);
        break;
      }
      case "R":
        state.direction = state.direction === 1 ? -1 : 1;
        emit(state, "reverse", "⇄ দিক বদলে গেল!", seat, null);
        advance(state, 1);
        break;
      case "D":
        state.pendingDraw += 2;
        state.pendingKind = "D";
        advance(state, 1);
        break;
      case "W4":
        state.pendingDraw += 4;
        state.pendingKind = "W4";
        advance(state, 1);
        break;
      default:
        advance(state, 1);
    }
    return;
  }

  // 7 and 0 are ordinary number cards — no hand swap / rotation.

  switch (card.v) {
    case "S": {
      const skipped = state.players[nextSeat];
      emit(state, "skip", `⊘ ${skipped?.name ?? ""} বাদ পড়ল!`, nextSeat, null);
      advance(state, 2);
      break;
    }
    case "R": {
      state.direction = state.direction === 1 ? -1 : 1;
      emit(state, "reverse", "⇄ দিক বদলে গেল!", seat, null);
      advance(state, unplacedSeats(state).length === 2 ? 2 : 1);
      break;
    }
    case "D":
      state.pendingDraw += 2;
      state.pendingKind = "D";
      advance(state, 1);
      break;
    case "W4":
      state.pendingDraw += 4;
      state.pendingKind = "W4";
      advance(state, 1);
      break;
    default:
      advance(state, 1);
  }
}

function applyDraw(state: GameState, seat: number) {
  const player = state.players[seat];
  if (!player) return;
  player.unoArmed = false; // hand size is about to change
  if (state.pendingDraw > 0) {
    const count = state.pendingDraw;
    state.pendingDraw = 0;
    state.pendingKind = null;
    drawCards(state, player, count);
    emit(state, "draw-penalty", `${player.name} ${count}টা কার্ড তুলল`, seat, null);
    advance(state, 1);
    return;
  }
  if (state.settings.drawUntilPlayable) {
    let count = 0;
    let card: Card | undefined;
    // Draw until a playable card shows up (deck reshuffles as needed).
    while (count < 40) {
      const drawn = drawCards(state, player, 1);
      card = drawn[0];
      if (!card) {
        // Deck and discard are both exhausted (every card is in a hand):
        // mark the draw as done so the player can pass instead of being
        // stuck with no legal move when the timer is off.
        if (count === 0) {
          state.hasDrawn = true;
          state.drawnCardId = null;
        }
        break;
      }
      count += 1;
      state.hasDrawn = true;
      state.drawnCardId = card.id;
      if (canPlay(state, card, player.hand)) break;
      card = undefined;
    }
    emit(
      state,
      "draw",
      count > 1
        ? `${player.name} মিল খুঁজতে ${count}টা কার্ড তুলল`
        : `${player.name} কার্ড তুলল`,
      seat,
      null,
    );
    setDeadline(state);
    return;
  }
  const drawn = drawCards(state, player, 1);
  const card = drawn[0];
  state.hasDrawn = true;
  state.drawnCardId = card?.id ?? null;
  emit(state, "draw", `${player.name} কার্ড তুলল`, seat, null);
  setDeadline(state);
}

function applyPass(state: GameState, seat: number) {
  const player = state.players[seat];
  if (player) emit(state, "pass", `${player.name} পাস দিল`, seat, null);
  advance(state, 1);
}

// Friend room, someone left mid-game: no bot takes the seat. Their turns
// are skipped (a pending +2/+4 still lands on their hand), the remaining
// friends keep playing, and if only one friend is left they win the round.
function settleLeftSeats(state: GameState) {
  if (state.phase !== "playing" || !humanOnlyRoom(state)) return;
  const active = state.players
    .map((p, seat) => ({ p, seat }))
    .filter(({ p }) => !p.left && p.place === null);
  if (active.length <= 1 && state.players.length > 1) {
    // One friend still in (or none): they take the next place, the
    // departed take the places after, and the round is decided.
    const last = active[0];
    if (last) {
      const place = placePlayer(state, last.seat);
      emit(
        state,
        "abandoned",
        place === 1
          ? `বাকি সবাই মাঝপথে খেলা ছেড়ে গেছে (abandoned) — ${last.p.name} জিতেছে`
          : `বাকিরা মাঝপথে খেলা ছেড়ে গেছে (abandoned) — ${last.p.name} ${PLACE_BN[place] ?? place} হয়েছে`,
        last.seat,
        null,
      );
    }
    finishRound(state);
    return;
  }
  let guard = 0;
  while (state.phase === "playing" && guard++ < 8) {
    const current = state.players[state.turn];
    if (!current?.left && current?.place === null) break;
    if (current?.place !== null && current?.place !== undefined) {
      // A placed player never takes a turn — pass over the seat.
      advance(state, 1);
    } else if (state.pendingDraw > 0) {
      applyDraw(state, state.turn);
    } else {
      emit(state, "pass", `${current?.name ?? ""} নেই — চাল বাদ গেল`, state.turn, null);
      advance(state, 1);
    }
  }
}

// Removing a seat outside play (lobby/finished) shifts every seat after it,
// so turn/winner indices must shift too — otherwise the finished overlay
// crowns the wrong player.
function splicePlayer(state: GameState, seat: number) {
  state.players.splice(seat, 1);
  const shift = (idx: number | null): number | null =>
    idx === null || idx === seat ? null : idx > seat ? idx - 1 : idx;
  state.winnerSeat = shift(state.winnerSeat);
  state.matchWinnerSeat = shift(state.matchWinnerSeat);
  if (state.turn > seat) state.turn -= 1;
  if (state.turn >= state.players.length) state.turn = 0;
}

// One expired turn: bots move, departed seats are skipped, idle humans
// draw (or take the pending penalty) and pass.
function applyTimeout(state: GameState) {
  const seat = state.turn;
  const player = state.players[seat];
  if (!player) return;
  if (botControlled(state, player)) {
    botMove(state);
  } else if (player.left) {
    settleLeftSeats(state);
  } else {
    emit(state, "timeout", `${player.name}-এর সময় শেষ!`, seat, null);
    if (state.pendingDraw > 0) {
      applyDraw(state, seat);
    } else if (state.hasDrawn) {
      applyPass(state, seat);
    } else {
      applyDraw(state, seat);
      if (state.phase === "playing" && state.turn === seat) applyPass(state, seat);
    }
  }
}

function bestColor(player: Player): Color {
  const counts: Record<Color, number> = { R: 0, Y: 0, G: 0, B: 0 };
  for (const c of player.hand) if (c.c !== "W") counts[c.c] += 1;
  return COLORS.reduce((a, b) => (counts[b] > counts[a] ? b : a), "R" as Color);
}

function botMove(state: GameState) {
  const seat = state.turn;
  const player = state.players[seat];
  if (!player || state.phase !== "playing" || player.place !== null) return;
  const level = state.settings.botLevel;
  const playable = player.hand.filter((c) => canPlay(state, c, player.hand));

  const nextSeat = seatAfter(state, seat, 1);
  const next = state.players[nextSeat];
  const nextDanger = next !== undefined && next.hand.length <= 2;

  const playChosen = (card: Card) => {
    const uno = level >= 3 ? true : Math.random() < (level <= 1 ? 0.65 : 0.92);
    applyPlay(state, seat, card, card.c === "W" ? bestColor(player) : null, uno);
  };

  if (state.pendingDraw > 0) {
    // forcePlay binds bots too: holding a stacking card means stacking
    // it, never voluntarily eating the penalty.
    if (
      playable.length > 0 &&
      (state.settings.forcePlay ||
        Math.random() < (level <= 1 ? 0.45 : level >= 3 ? 1 : 0.85))
    ) {
      const card = playable.sort((a, b) => cardPoints(a) - cardPoints(b))[0];
      if (card) return playChosen(card);
    }
    return applyDraw(state, seat);
  }

  if (playable.length === 0) {
    if (state.hasDrawn) return applyPass(state, seat);
    applyDraw(state, seat);
    // Play the drawn card right away if it fits.
    const drawn = player.hand.find((c) => c.id === state.drawnCardId);
    if (drawn && canPlay(state, drawn, player.hand) && state.phase === "playing" && state.turn === seat) {
      return playChosen(drawn);
    }
    if (state.phase === "playing" && state.turn === seat) applyPass(state, seat);
    return;
  }

  if (level <= 1) {
    const card = playable[Math.floor(Math.random() * playable.length)];
    if (card) return playChosen(card);
    return;
  }
  // Prefer action cards when the next player is about to win; otherwise shed
  // high-point cards and keep wilds in reserve.
  const scored = playable.map((card) => {
    let score = cardPoints(card);
    if (card.v === "W") score -= 30;
    if (card.v === "W4") score -= nextDanger ? -40 : 45;
    if ((card.v === "S" || card.v === "D" || card.v === "R") && nextDanger) score += 40;
    if (card.c !== "W" && card.c === state.currentColor) score += 5;
    score += Math.random() * 8;
    return { card, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const chosen = scored[0]?.card;
  if (chosen) playChosen(chosen);
}

function startRound(state: GameState) {
  if (state.matchWinnerSeat !== null) {
    // New match: scores reset, round wins kept for bragging rights.
    for (const p of state.players) p.score = 0;
    state.matchWinnerSeat = null;
  }
  state.round += 1;
  state.rematchVotes = [];
  state.phase = "playing";
  state.winnerSeat = null;
  state.roundScore = 0;
  state.pendingDraw = 0;
  state.pendingKind = null;
  state.direction = 1;
  state.hasDrawn = false;
  state.drawnCardId = null;
  state.deck = buildDeck(
    state.round,
    state.players.length * state.settings.cardsPerPlayer > 80 ? 2 : 1,
  );
  state.discard = [];
  for (const p of state.players) {
    p.hand = [];
    p.left = p.left && !p.isBot ? p.left : false;
    p.unoArmed = false;
    p.unoSettled = false;
    // Card-view permission is per-round: a grant from last round must
    // never silently carry into the next one.
    p.shareHandWithPlaced = false;
    p.place = null;
    p.roundPoints = 0;
  }
  for (let i = 0; i < state.settings.cardsPerPlayer; i++) {
    for (const p of state.players) {
      const card = state.deck.pop();
      if (card) p.hand.push(card);
    }
  }
  // Flip a number card to open.
  let starter: Card | undefined;
  const skipped: Card[] = [];
  while (state.deck.length > 0) {
    const card = state.deck.pop();
    if (!card) break;
    if (/^[0-9]$/.test(card.v)) {
      starter = card;
      break;
    }
    skipped.push(card);
  }
  state.deck = shuffle([...state.deck, ...skipped]);
  if (starter) {
    state.discard.push(starter);
    state.currentColor = starter.c as Color;
  }
  const activeSeats = state.players
    .map((p, seat) => ({ p, seat }))
    .filter(({ p }) => p.isBot || !p.left)
    .map(({ seat }) => seat);
  state.turn =
    activeSeats[Math.floor(Math.random() * activeSeats.length)] ??
    Math.floor(Math.random() * state.players.length);
  setDeadline(state);
  const first = state.players[state.turn];
  emit(
    state,
    "start",
    `রাউন্ড ${state.round} শুরু! প্রথম চাল ${first?.name ?? ""}-এর`,
    state.turn,
    starter ?? null,
  );
}

function newState(settings: Settings): GameState {
  return {
    phase: "lobby",
    settings,
    players: [],
    spectators: [],
    deck: [],
    discard: [],
    currentColor: "R",
    turn: 0,
    direction: 1,
    pendingDraw: 0,
    pendingKind: null,
    hasDrawn: false,
    drawnCardId: null,
    winnerSeat: null,
    roundScore: 0,
    round: 0,
    turnDeadline: null,
    eventSeq: 0,
    lastEvent: null,
    log: [],
    statsRecordedRound: 0,
    matchWinnerSeat: null,
    chatSeq: 0,
    tournament: null,
    tournamentRecorded: false,
    rematchVotes: [],
    removedKeys: [],
  };
}

// ---------------------------------------------------------------- storage

type RoomRow = typeof schema.rooms.$inferSelect;

async function loadRoom(ctx: Ctx, code: string): Promise<{ row: RoomRow; state: GameState }> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.rooms)
    .where(eq(schema.rooms.code, code.toUpperCase()))
    .limit(1);
  const row = rows[0];
  if (!row) throw new Error("রুম পাওয়া যায়নি — কোডটা ঠিক আছে তো?");
  const state = JSON.parse(row.state) as GameState;
  // A room saved by an older build may be missing whole fields this build
  // reads unconditionally (spectators, log, settings…). Backfill every
  // field with a safe default instead of throwing — a throw here surfaces
  // as a dead room screen for whoever reopens that room.
  state.phase ??= "lobby";
  state.players = Array.isArray(state.players) ? state.players : [];
  state.spectators = Array.isArray(state.spectators) ? state.spectators : [];
  state.deck = Array.isArray(state.deck) ? state.deck : [];
  state.discard = Array.isArray(state.discard) ? state.discard : [];
  state.log = Array.isArray(state.log) ? state.log : [];
  state.currentColor ??= "R";
  state.turn = Number.isInteger(state.turn) ? state.turn : 0;
  state.direction = state.direction === -1 ? -1 : 1;
  state.pendingDraw = typeof state.pendingDraw === "number" ? state.pendingDraw : 0;
  state.hasDrawn ??= false;
  state.drawnCardId ??= null;
  state.winnerSeat ??= null;
  state.roundScore = typeof state.roundScore === "number" ? state.roundScore : 0;
  state.round = typeof state.round === "number" ? state.round : 0;
  state.turnDeadline ??= null;
  state.eventSeq = typeof state.eventSeq === "number" ? state.eventSeq : 0;
  state.lastEvent ??= null;
  state.statsRecordedRound =
    typeof state.statsRecordedRound === "number" ? state.statsRecordedRound : 0;
  // Rooms saved before newer house rules existed get sensible defaults.
  state.settings = Object.assign(
    {
      cardsPerPlayer: 8,
      maxPlayers: 4,
      timerSec: 0,
      stacking: true,
      isPublic: false,
      drawUntilPlayable: false,
      unoPenalty: true,
      unoPenaltyOnce: true,
      forcePlay: false,
      wildFourStrict: false,
      botLevel: 2,
      targetScore: 0,
    },
    state.settings,
  );
  // Legacy rooms saved with the removed 7-0 rule: drop the setting, and if a
  // hand-swap choice was pending, cancel it and pass the turn on so the
  // game is not stuck waiting for a picker that no longer exists.
  const legacy = state as GameState & { pendingSwapSeat?: number | null };
  delete (state.settings as Settings & { sevenZero?: boolean }).sevenZero;
  // Jump-in was removed entirely: only the turn player may play.
  delete (state.settings as Settings & { jumpIn?: boolean }).jumpIn;
  if (legacy.pendingSwapSeat != null && state.phase === "playing" && state.players.length > 1) {
    const n = state.players.length;
    state.turn = (((legacy.pendingSwapSeat + state.direction) % n) + n) % n;
    state.hasDrawn = false;
    state.drawnCardId = null;
    setDeadline(state);
  }
  delete legacy.pendingSwapSeat;
  state.pendingKind ??= null;
  // Legacy room with a pending penalty but no recorded kind: the top
  // discard card is the +2/+4 that started it — backfill so a Wild +4 can
  // never counter a +2 (or vice versa) in old rooms either.
  if (state.pendingDraw > 0 && !state.pendingKind) {
    const top = topCard(state);
    if (top && (top.v === "D" || top.v === "W4")) state.pendingKind = top.v;
  }
  state.matchWinnerSeat ??= null;
  state.tournament ??= null;
  state.tournamentRecorded ??= false;
  state.removedKeys = Array.isArray(state.removedKeys) ? state.removedKeys : [];
  state.rematchVotes = Array.isArray(state.rematchVotes) ? state.rematchVotes : [];
  state.chatSeq ??= state.eventSeq;
  for (const p of state.players) {
    p.hand = Array.isArray(p.hand) ? p.hand : [];
    p.isBot ??= false;
    p.left ??= false;
    p.score = typeof p.score === "number" ? p.score : 0;
    p.wins = typeof p.wins === "number" ? p.wins : 0;
    p.unoArmed ??= false;
    p.unoSettled ??= false;
    p.shareHandWithPlaced ??= false;
    p.place = typeof p.place === "number" ? p.place : null;
    p.roundPoints = typeof p.roundPoints === "number" ? p.roundPoints : 0;
    p.avatarKey ??= null;
  }
  for (const s of state.spectators) s.avatarKey ??= null;
  return { row, state };
}

const CONFLICT_MSG = "আরেকজন একই সময়ে চাল দিয়েছে — স্ক্রিন আপডেট হচ্ছে, আবার চেষ্টা করো";

// Optimistic concurrency: the whole game state is one JSON blob, so a save
// only lands if the stored state is still the one this request loaded.
// Without this, two simultaneous moves (a play + a bot drive, two settings
// taps, a timeout + a play) silently overwrite each other and a card move
// vanishes. Side effects (stats, bracket) run only after the conditional
// update commits, so a rejected save leaves no trace; their once-only
// markers are set before stringifying so they persist with it. Game events
// surface as on-screen banners/ticker only — never as chat messages.
async function saveRoom(ctx: Ctx, row: RoomRow, state: GameState) {
  const db = ctx.db<typeof schema>();
  const statsDue =
    state.phase === "finished" && state.statsRecordedRound !== state.round;
  if (statsDue) state.statsRecordedRound = state.round;
  const tournamentDue =
    state.phase === "finished" &&
    !!state.tournament &&
    !state.tournamentRecorded &&
    state.winnerSeat !== null;
  if (tournamentDue) state.tournamentRecorded = true;

  const nextState = JSON.stringify(state);
  const updated = await db
    .update(schema.rooms)
    .set({
      state: nextState,
      phase: state.phase,
      isPublic: state.settings.isPublic ? 1 : 0,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.rooms.id, row.id), eq(schema.rooms.state, row.state)))
    .returning({ id: schema.rooms.id });
  if (updated.length === 0) throw new Error(CONFLICT_MSG);
  row.state = nextState;
  row.phase = state.phase;

  // Committed. Side effects are best-effort from here: throwing now would
  // tell the player their move failed when it actually landed.
  if (statsDue) {
    try {
      await recordStats(ctx, state);
    } catch {
      /* marker already persisted, so stats cannot double-count */
    }
  }
  if (tournamentDue) {
    try {
      await recordTournamentWinner(ctx, state);
    } catch {
      /* bracket reconcile on the next tournament poll records it */
    }
  }
  ctx.invalidateQueries();
}

// Atomic increment upsert: two rooms finishing at the same moment for
// the same player used to race select-then-write and lose a result
// (or throw on the primary key and error the winning play).
async function bumpPlayerStats(
  ctx: Ctx,
  player: Player,
  delta: { wins: number; games: number; abandoned: number; points: number },
) {
  const db = ctx.db<typeof schema>();
  await db
    .insert(schema.playerStats)
    .values({
      identityKey: player.key,
      name: player.name,
      avatar: player.avatar,
      avatarKey: player.avatarKey ?? null,
      wins: delta.wins,
      games: delta.games,
      abandoned: delta.abandoned,
      points: delta.points,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: schema.playerStats.identityKey,
      set: {
        name: player.name,
        avatar: player.avatar,
        // A seat without the photo (joined from a device/context that
        // does not carry it) must not wipe the saved photo — deleting
        // goes through clearAvatar only.
        ...(player.avatarKey ? { avatarKey: player.avatarKey } : {}),
        wins: sql`${schema.playerStats.wins} + ${delta.wins}`,
        games: sql`${schema.playerStats.games} + ${delta.games}`,
        abandoned: sql`${schema.playerStats.abandoned} + ${delta.abandoned}`,
        points: sql`${schema.playerStats.points} + ${delta.points}`,
        updatedAt: new Date(),
      },
    });
}

async function recordStats(ctx: Ctx, state: GameState) {
  for (const [seat, p] of state.players.entries()) {
    if (p.isBot) continue;
    await bumpPlayerStats(ctx, p, {
      wins: seat === state.winnerSeat ? 1 : 0,
      games: 1,
      // A seat that left mid-round is recorded as abandoned in the
      // player's history, alongside the game itself.
      abandoned: p.left && seat !== state.winnerSeat ? 1 : 0,
      points: p.roundPoints ?? 0,
    });
    await recordDaily(ctx, p, {
      wins: seat === state.winnerSeat ? 1 : 0,
      games: 1,
      points: p.roundPoints ?? 0,
    });
  }
}

// The last human leaving a bot room deletes the room, so no finished round
// ever records it — record the abandoned game in their history directly.
async function recordAbandoned(ctx: Ctx, player: Player) {
  await bumpPlayerStats(ctx, player, {
    wins: 0,
    games: 1,
    abandoned: 1,
    points: 0,
  });
  await recordDaily(ctx, player, { wins: 0, games: 1, points: 0 });
}

// Rematch vote: majority of the human players still at the table.
// Bots don't vote; a lone human vs bots passes with their single vote.
function rematchInfo(state: GameState, me: string) {
  const humans = state.players
    .map((pl, seat) => ({ pl, seat }))
    .filter(({ pl }) => !pl.isBot && !pl.left);
  const votes = (state.rematchVotes ?? []).filter((seat) =>
    humans.some((h) => h.seat === seat),
  );
  const mySeat = state.players.findIndex((pl) => pl.key === me);
  return {
    votes,
    needed: humans.length === 0 ? 1 : Math.floor(humans.length / 2) + 1,
    humanCount: humans.length,
    myVote: votes.includes(mySeat),
  };
}

// Asia/Dhaka calendar day (YYYY-MM-DD) for the daily leaderboard —
// the day rolls over at midnight Bangladesh time for everyone.
function dhakaDay(at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

async function recordDaily(
  ctx: Ctx,
  player: Player,
  delta: { wins: number; games: number; points: number },
) {
  const db = ctx.db<typeof schema>();
  const day = dhakaDay();
  await db
    .insert(schema.dailyStats)
    .values({
      identityKey: player.key,
      day,
      name: player.name,
      avatar: player.avatar,
      avatarKey: player.avatarKey ?? null,
      wins: delta.wins,
      games: delta.games,
      points: delta.points,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.dailyStats.identityKey, schema.dailyStats.day],
      set: {
        name: player.name,
        avatar: player.avatar,
        // Same no-wipe rule as bumpPlayerStats.
        ...(player.avatarKey ? { avatarKey: player.avatarKey } : {}),
        wins: sql`${schema.dailyStats.wins} + ${delta.wins}`,
        games: sql`${schema.dailyStats.games} + ${delta.games}`,
        points: sql`${schema.dailyStats.points} + ${delta.points}`,
        updatedAt: new Date(),
      },
    });
}

// ---------------------------------------------------------------- views

const cardSchema = z.object({ id: z.string(), c: z.string(), v: z.string() });
const settingsSchema = z.object({
  cardsPerPlayer: z.number(),
  maxPlayers: z.number(),
  timerSec: z.number(),
  stacking: z.boolean(),
  isPublic: z.boolean(),
  drawUntilPlayable: z.boolean(),
  unoPenalty: z.boolean(),
  unoPenaltyOnce: z.boolean(),
  forcePlay: z.boolean(),
  wildFourStrict: z.boolean(),
  botLevel: z.number(),
  targetScore: z.number(),
});
const roomViewSchema = z.object({
  code: z.string(),
  phase: z.enum(["lobby", "playing", "finished"]),
  settings: settingsSchema,
  isHost: z.boolean(),
  role: z.enum(["player", "spectator", "none"]),
  mySeat: z.number(),
  // Seat used for voice signaling: the player seat, or 100 + spectator
  // index for a spectator (who may listen in), or -1 for non-members.
  voiceSeat: z.number(),
  players: z.array(
    z.object({
      seat: z.number(),
      name: z.string(),
      avatar: z.string(),
      avatarUrl: z.string().nullable(),
      isBot: z.boolean(),
      left: z.boolean(),
      handCount: z.number(),
      score: z.number(),
      wins: z.number(),
      isMe: z.boolean(),
      isHost: z.boolean(),
      isTurn: z.boolean(),
      unoArmed: z.boolean(),
      // Finishing place this round (1 = first out, watch-only after);
      // null while still playing. roundPoints: points earned at placement.
      place: z.number().nullable(),
      roundPoints: z.number(),
      // This player granted placed (finished, watch-only) players
      // permission to see their hand. visibleHand carries the actual
      // cards ONLY when the caller is placed, this player is still
      // playing, and permission is on (bots always allow it — they
      // have no privacy to protect); otherwise null.
      shareHand: z.boolean(),
      // Their phone reported a slow connection recently: badge on photo.
      netSlow: z.boolean(),
      visibleHand: z.array(cardSchema).nullable(),
      level: z.number(),
      // Lifetime record for the opponent-stats sheet; null for bots.
      stats: publicStatsSchema.nullable(),
      // Friend system: opaque public handle + relation to the caller,
      // so the lobby can offer "add friend" without exposing identity keys.
      publicId: z.string().nullable(),
      relation: z.enum(["me", "bot", "friend", "pending_out", "pending_in", "none"]),
    }),
  ),
  voice: z.array(
    z.object({ seat: z.number(), muted: z.boolean(), listenOnly: z.boolean() }),
  ),
  tournament: z
    .object({ code: z.string(), matchId: z.string() })
    .nullable(),
  // Tournament match where a player has not opened the table yet: the
  // turn timer has not started.
  waitingForOpponent: z.boolean(),
  myUnoArmed: z.boolean(),
  myUnoSettled: z.boolean(),
  spectators: z.array(
    z.object({
      name: z.string(),
      avatar: z.string(),
      avatarUrl: z.string().nullable(),
      isMe: z.boolean(),
      netSlow: z.boolean(),
    }),
  ),
  myHand: z.array(cardSchema),
  playableIds: z.array(z.string()),
  topCard: cardSchema.nullable(),
  currentColor: z.string(),
  deckCount: z.number(),
  pendingDraw: z.number(),
  pendingKind: z.enum(["D", "W4"]).nullable(),
  direction: z.number(),
  turnSeat: z.number(),
  hasDrawn: z.boolean(),
  drawnCardId: z.string().nullable(),
  winnerSeat: z.number().nullable(),
  matchWinnerSeat: z.number().nullable(),
  // Rematch vote after a finished round: who voted, how many votes a
  // majority needs, and whether the caller has voted.
  rematch: z.object({
    votes: z.array(z.number()),
    needed: z.number(),
    humanCount: z.number(),
    myVote: z.boolean(),
  }),
  roundScore: z.number(),
  round: z.number(),
  turnDeadline: z.number().nullable(),
  serverNow: z.number(),
  eventSeq: z.number(),
  lastEvent: z
    .object({
      id: z.number(),
      kind: z.string(),
      text: z.string(),
      seat: z.number(),
      card: cardSchema.nullable(),
      at: z.number(),
    })
    .nullable(),
  log: z.array(z.object({ id: z.number(), text: z.string(), kind: z.string(), at: z.number() })),
  messages: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      avatar: z.string(),
      avatarUrl: z.string().nullable(),
      text: z.string(),
      kind: z.string(),
      mine: z.boolean(),
      at: z.number(),
      // Voice messages only: playable audio URL + recorded length.
      audioUrl: z.string().nullable(),
      durationSec: z.number().nullable(),
      // Voice messages only: the effect the sender picked (null = plain).
      voiceEffect: z.enum(VOICE_EFFECTS).nullable(),
      // Sent by someone watching as a spectator, not seated as a player.
      fromSpectator: z.boolean(),
      // Sender seat (100+ spectator, -1 gone) so reactions can fly
      // from that player's photo to the table centre.
      senderSeat: z.number(),
    }),
  ),
});
type RoomView = z.infer<typeof roomViewSchema>;

// Voice signaling seat for a caller: players use their seat, spectators
// use 100 + their spectator index so they can listen in (and talk if they
// enable their mic) without colliding with a player seat. -1 = not in room.
function voiceSeatFor(state: GameState, me: string): number {
  const seat = state.players.findIndex((p) => p.key === me);
  if (seat >= 0) return seat;
  const spec = state.spectators.findIndex((s) => s.key === me);
  return spec >= 0 ? 100 + spec : -1;
}

async function roomView(
  ctx: Ctx,
  row: RoomRow,
  state: GameState,
  me: string,
): Promise<RoomView> {
  const db = ctx.db<typeof schema>();
  const mySeat = state.players.findIndex((p) => p.key === me);
  const mePlayer = mySeat >= 0 ? state.players[mySeat] : undefined;
  const isSpectator = state.spectators.some((s) => s.key === me);
  const myTurn = state.phase === "playing" && mySeat === state.turn;
  // Only a placed player (finished, watch-only) may ever receive another
  // player's cards, and only from a still-playing player who granted
  // permission (bots always allow it). Spectators and players still in
  // the round never see anyone else's hand.
  const callerPlaced =
    state.phase === "playing" && !!mePlayer && (mePlayer.place ?? null) !== null;
  const humanKeys = [
    ...state.players.filter((p) => !p.isBot).map((p) => p.key),
    ...state.spectators.map((s) => s.key),
  ];
  // Every poll and every move answer runs through here, so these queries
  // run in parallel instead of one after another — six sequential round
  // trips to the DB were a visible slice of each move's delay.
  // Chat shows player messages only; legacy "system" rows (old server
  // announcements) are excluded so they never reappear in the chat box.
  // Reactions are fetched separately with their own small quota: in one
  // shared 60-row window a burst of emoji reactions pushed the actual
  // chat/voice history out of the drawer.
  // Voice presence: ICE/offer traffic must never push a heartbeat out of
  // the window (that made connected players vanish from the voice bar).
  // 95s window: a backgrounded phone tab/WebView can throttle timers to
  // about once a minute, and the old 35s window made a still-connected
  // player vanish — peers then tore the call down and voice cut out.
  // A real exit still sends an explicit leave, which wins immediately.
  const [chatMsgs, reactionMsgs, statRows, profileRows, relationByKey, voiceRows] =
    await Promise.all([
      db
        .select()
        .from(schema.messages)
        .where(
          and(
            eq(schema.messages.roomId, row.id),
            ne(schema.messages.kind, "system"),
            ne(schema.messages.kind, "reaction"),
          ),
        )
        .orderBy(desc(schema.messages.id))
        .limit(60),
      db
        .select()
        .from(schema.messages)
        .where(and(eq(schema.messages.roomId, row.id), eq(schema.messages.kind, "reaction")))
        .orderBy(desc(schema.messages.id))
        .limit(20),
      humanKeys.length
        ? db
            .select()
            .from(schema.playerStats)
            .where(inArray(schema.playerStats.identityKey, humanKeys))
        : Promise.resolve([]),
      humanKeys.length
        ? db
            .select()
            .from(schema.playerProfiles)
            .where(inArray(schema.playerProfiles.identityKey, humanKeys))
        : Promise.resolve([]),
      relationsFor(ctx, me, humanKeys),
      db
        .select({
          fromSeat: schema.voiceSignals.fromSeat,
          kind: schema.voiceSignals.kind,
          payload: schema.voiceSignals.payload,
        })
        .from(schema.voiceSignals)
        .where(
          and(
            eq(schema.voiceSignals.roomCode, row.code),
            inArray(schema.voiceSignals.kind, ["presence", "leave"]),
            gt(schema.voiceSignals.createdAt, new Date(Date.now() - 95000)),
          ),
        )
        .orderBy(desc(schema.voiceSignals.id))
        .limit(200),
    ]);
  const msgs = [...chatMsgs, ...reactionMsgs].sort((a, b) => b.id - a.id);
  // Voice messages store {"k": blobKey, "d": seconds, "e": effect} as text.
  const voiceMeta = new Map<
    number,
    { key: string; durationSec: number; effect: VoiceEffect }
  >();
  for (const m of msgs) {
    if (m.kind !== "voice") continue;
    try {
      const parsed = JSON.parse(m.text) as { k?: unknown; d?: unknown; e?: unknown };
      if (typeof parsed.k === "string" && /^voice\/[A-Za-z0-9._-]{8,100}$/.test(parsed.k))
        voiceMeta.set(m.id, {
          key: parsed.k,
          durationSec: typeof parsed.d === "number" ? parsed.d : 0,
          effect: VOICE_EFFECTS.includes(parsed.e as VoiceEffect)
            ? (parsed.e as VoiceEffect)
            : "normal",
        });
    } catch {
      /* malformed voice row renders as a plain bubble */
    }
  }
  const urls = await avatarUrls(ctx, [
    ...state.players.map((p) => p.avatarKey),
    ...state.spectators.map((s) => s.avatarKey),
    ...msgs.map((m) => m.avatarKey),
    ...[...voiceMeta.values()].map((v) => v.key),
  ]);
  const urlFor = (key: string | null | undefined) => (key ? (urls.get(key) ?? null) : null);
  const statsByKey = new Map(statRows.map((r) => [r.identityKey, publicStats(r)]));
  const publicIdByKey = new Map(profileRows.map((r) => [r.identityKey, r.publicId]));
  const netSlowByKey = new Map(
    profileRows.map((r) => [
      r.identityKey,
      !!r.netSlow && !!r.netAt && Date.now() - r.netAt.getTime() < 20000,
    ]),
  );
  const voiceBySeat = new Map<
    number,
    { seat: number; muted: boolean; listenOnly: boolean }
  >();
  const voiceSeenSeats = new Set<number>();
  for (const r of voiceRows) {
    if (r.kind !== "presence" && r.kind !== "leave") continue;
    if (voiceSeenSeats.has(r.fromSeat)) continue;
    voiceSeenSeats.add(r.fromSeat);
    const seatExists =
      r.fromSeat >= 100
        ? !!state.spectators[r.fromSeat - 100]
        : !!state.players[r.fromSeat] && !state.players[r.fromSeat]?.isBot;
    if (r.kind === "presence" && seatExists) {
      let muted = false;
      let listenOnly = false;
      try {
        const parsed = JSON.parse(r.payload) as {
          muted?: boolean;
          listenOnly?: boolean;
        };
        muted = !!parsed.muted;
        listenOnly = !!parsed.listenOnly;
      } catch { /* ignore */ }
      voiceBySeat.set(r.fromSeat, { seat: r.fromSeat, muted, listenOnly });
    }
  }
  return {
    code: row.code,
    phase: state.phase,
    settings: state.settings,
    isHost: row.hostKey === me,
    role: mySeat >= 0 ? "player" : isSpectator ? "spectator" : "none",
    mySeat,
    voiceSeat: voiceSeatFor(state, me),
    players: state.players.map((p, seat) => ({
      seat,
      name: p.name,
      avatar: p.avatar,
      avatarUrl: urlFor(p.avatarKey),
      isBot: p.isBot,
      left: p.left,
      handCount: p.hand.length,
      score: p.score,
      wins: p.wins,
      isMe: p.key === me,
      isHost: p.key === row.hostKey,
      isTurn: state.phase === "playing" && state.turn === seat,
      unoArmed: p.unoArmed ?? false,
      place: p.place ?? null,
      roundPoints: p.roundPoints ?? 0,
      shareHand: !!p.shareHandWithPlaced,
      netSlow: !p.isBot && !!netSlowByKey.get(p.key),
      visibleHand:
        callerPlaced &&
        p.key !== me &&
        (p.place ?? null) === null &&
        (p.isBot || !!p.shareHandWithPlaced)
          ? p.hand
          : null,
      level: p.isBot ? 0 : (statsByKey.get(p.key)?.level.level ?? 1),
      stats: p.isBot ? null : (statsByKey.get(p.key) ?? publicStats(undefined)),
      publicId: p.isBot ? null : (publicIdByKey.get(p.key) ?? null),
      relation: p.isBot
        ? ("bot" as const)
        : p.key === me
          ? ("me" as const)
          : (relationByKey.get(p.key) ?? ("none" as const)),
    })),
    voice: [...voiceBySeat.values()].sort((a, b) => a.seat - b.seat),
    tournament: state.tournament
      ? { code: state.tournament.code, matchId: state.tournament.matchId }
      : null,
    waitingForOpponent:
      state.phase === "playing" &&
      !!state.tournament?.entered &&
      !state.tournament.entered.every(Boolean),
    myUnoArmed: mePlayer?.unoArmed ?? false,
    myUnoSettled: mePlayer?.unoSettled ?? false,
    spectators: state.spectators.map((s) => ({
      name: s.name,
      avatar: s.avatar,
      avatarUrl: urlFor(s.avatarKey),
      isMe: s.key === me,
      netSlow: !!netSlowByKey.get(s.key),
    })),
    myHand: mePlayer ? mePlayer.hand : [],
    // Only the turn player may play — no out-of-turn plays of any kind.
    playableIds:
      mePlayer && myTurn
        ? mePlayer.hand.filter((c) => canPlay(state, c, mePlayer.hand)).map((c) => c.id)
        : [],
    topCard: topCard(state),
    currentColor: state.currentColor,
    deckCount: state.deck.length,
    pendingDraw: state.pendingDraw,
    pendingKind: state.pendingKind ?? null,
    direction: state.direction,
    turnSeat: state.turn,
    hasDrawn: myTurn ? state.hasDrawn : false,
    drawnCardId: myTurn ? state.drawnCardId : null,
    winnerSeat: state.winnerSeat,
    matchWinnerSeat: state.matchWinnerSeat,
    rematch: rematchInfo(state, me),
    roundScore: state.roundScore,
    round: state.round,
    turnDeadline: state.turnDeadline,
    serverNow: Date.now(),
    eventSeq: state.eventSeq,
    lastEvent: state.lastEvent,
    log: state.log.slice(-25),
    messages: msgs
      .reverse()
      .map((m) => ({
        id: m.id,
        name: m.name,
        avatar: m.avatar,
        avatarUrl: urlFor(m.avatarKey),
        text: m.kind === "voice" ? "ভয়েস মেসেজ" : m.text,
        kind: m.kind,
        mine: m.senderKey === me,
        at: m.createdAt.getTime(),
        audioUrl: voiceMeta.has(m.id) ? urlFor(voiceMeta.get(m.id)?.key) : null,
        durationSec: voiceMeta.get(m.id)?.durationSec ?? null,
        voiceEffect:
          m.kind === "voice" ? (voiceMeta.get(m.id)?.effect ?? "normal") : null,
        fromSpectator: state.spectators.some((s) => s.key === m.senderKey),
        senderSeat: (() => {
          const seat = state.players.findIndex((p) => p.key === m.senderKey);
          if (seat >= 0) return seat;
          const spec = state.spectators.findIndex((s) => s.key === m.senderKey);
          return spec >= 0 ? 100 + spec : -1;
        })(),
      })),
  };
}

// ---------------------------------------------------------------- inputs

const clientKey = z.string().min(8).max(80);
const codeInput = z.string().trim().min(4).max(8);
const nameInput = z.string().trim().min(1).max(24);
const avatarInput = z.string().min(1).max(8);
const avatarKeyInput = z.string().max(120).nullable().optional();
const settingsInput = z.object({
  cardsPerPlayer: z.union([
    z.literal(7),
    z.literal(8),
    z.literal(10),
    z.literal(15),
    z.literal(20),
    z.literal(25),
  ]),
  maxPlayers: z.number().int().min(2).max(4),
  timerSec: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(60)]),
  stacking: z.boolean(),
  isPublic: z.boolean(),
  drawUntilPlayable: z.boolean().default(false),
  unoPenalty: z.boolean().default(true),
  unoPenaltyOnce: z.boolean().default(true),
  forcePlay: z.boolean().default(false),
  wildFourStrict: z.boolean().default(false),
  botLevel: z.number().int().min(1).max(3).default(2),
  targetScore: z.union([z.literal(0), z.literal(100), z.literal(200), z.literal(500)]).default(0),
});

function makeCode(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function addBot(state: GameState) {
  const used = new Set(state.players.map((p) => p.name));
  const idx = BOT_NAMES.findIndex((n) => !used.has(n));
  const i = idx >= 0 ? idx : state.players.length;
  state.players.push({
    key: `bot:${Math.random().toString(36).slice(2, 10)}`,
    name: BOT_NAMES[i % BOT_NAMES.length] as string,
    avatar: BOT_AVATARS[i % BOT_AVATARS.length] as string,
    avatarKey: null,
    isBot: true,
    left: false,
    hand: [],
    score: 0,
    wins: 0,
    unoArmed: false,
    unoSettled: false,
    shareHandWithPlaced: false,
      place: null,
      roundPoints: 0,
  });
}

function requireHost(row: RoomRow, me: string) {
  if (row.hostKey !== me) throw new Error("শুধু হোস্ট এটা করতে পারবে");
}

function requireTurn(state: GameState, me: string): number {
  if (state.phase !== "playing") throw new Error("খেলা চলছে না");
  const seat = state.players.findIndex((p) => p.key === me);
  if (seat < 0) throw new Error("তুমি এই রুমের খেলোয়াড় না");
  // A departed seat is bot-driven (bot room) or skipped (friend room);
  // the human must rejoin first, or both would drive the same seat.
  if (state.players[seat]?.left)
    throw new Error("তুমি খেলা ছেড়ে গিয়েছিলে — আগে আবার খেলায় ফিরো");
  if (seat !== state.turn) throw new Error("এখন তোমার চাল না");
  return seat;
}

// ---------------------------------------------------------------- tournament
// Single-elimination bracket (2, 3 or 4 entrants; older 8-player brackets
// still finish). Every match is a real 1v1 UNO room with both seats
// pre-filled; one round decides the match and the winner advances
// automatically when that room finishes. With 3 entrants one player gets a
// bye straight into the final and the other two play the semifinal.

interface Entrant {
  key: string;
  name: string;
  avatar: string;
  avatarKey: string | null;
  isBot: boolean;
}
interface TMatch {
  id: string;
  round: number;
  slot: number;
  a: number | null;
  b: number | null;
  winner: number | null;
  roomCode: string | null;
  status: "waiting" | "ready" | "playing" | "done";
  // Series score inside this match (best-of): games won by a / b.
  winsA: number;
  winsB: number;
  // 0 = league stage, 1 = final stage (qualifiers only).
  stage: number;
  // Winner entrant of each finished game, in order (streak / comeback
  // / last-game-double bonuses are computed from this).
  history?: number[];
  // +2/+4 cards played by each side across the series (MVP race).
  powerA?: number;
  powerB?: number;
  // FFA (everyone in one game): entrant indices by finishing place,
  // one array per finished game; powerAll = +2/+4 per entrant.
  placements?: number[][];
  powerAll?: number[];
}
interface TournamentState {
  name: string;
  size: number;
  phase: "open" | "playing" | "finished";
  entrants: Entrant[];
  matches: TMatch[];
  champion: number | null;
  lastBotAdvance: number;
  // Games per match: 1, 3 or 5 (host picks at creation, default 3).
  bestOf: number;
  // Champion bonus points already paid (once per tournament).
  bonusAwarded: boolean;
  // 0 = league, 1 = final stage for qualifiers (3/4 players).
  stage: number;
  // Host-set point values chosen when creating the tournament:
  // how many points a game win / series win / champion bonus pays.
  pointRules?: {
    gameWin: number;
    seriesWin: number;
    championBonus: number;
    streak2: number;
    streak3: number;
    comeback: number;
    sweep: number;
    mvp: number;
    place2: number;
    place3: number;
    place4: number;
  };
  // "duel" = 1v1 league matches; "ffa" = everyone in one game.
  format?: "duel" | "ffa";
}
export const TOURNAMENT_BONUS_POINTS = 100;
type TournamentRow = typeof schema.tournaments.$inferSelect;

function tournamentRounds(size: number): number {
  if (size <= 2) return 1;
  if (size === 3) return 2;
  return Math.log2(size);
}

function buildMatches(size: number, entrants: Entrant[]): TMatch[] {
  // Points league, no knockout: every entrant plays every other
  // entrant in a best-of series; most points at the end is champion.
  void entrants;
  const matches: TMatch[] = [];
  let slot = 0;
  for (let a = 0; a < size; a++) {
    for (let b = a + 1; b < size; b++) {
      matches.push({
        id: `r0m${slot}`,
        round: 0,
        slot: slot++,
        a,
        b,
        winner: null,
        roomCode: null,
        status: "ready",
        winsA: 0,
        winsB: 0,
        stage: 0,
      });
    }
  }
  return matches;
}

// League standings — the full point distribution (shown to players
// in the tournament tab and scoreboard breakdown):
//   game win .................... 10 pts
//   last game of a series ....... double (10 + 10 extra)
//   win streak .................. 2 in a row +5, 3+ in a row +10/game
//   comeback series win ......... +10 (trailed at any point)
//   series win .................. +15
//   clean sweep ................. +10 (opponent won no game)
//   MVP (most +2/+4, min 3) ..... +10 (ties: everyone tied gets it)
//   champion .................... +100 lifetime bonus points
function pointRules(t: TournamentState) {
  const r = t.pointRules;
  const num = (v: number | undefined, fallback: number) =>
    typeof v === "number" && v >= 0 ? v : fallback;
  const gameWin = num(r?.gameWin, 10) || 10;
  return {
    gameWin,
    seriesWin: num(r?.seriesWin, 15),
    championBonus: num(r?.championBonus, TOURNAMENT_BONUS_POINTS),
    streak2: num(r?.streak2, 5),
    streak3: num(r?.streak3, 10),
    comeback: num(r?.comeback, 10),
    sweep: num(r?.sweep, 10),
    mvp: num(r?.mvp, 10),
    place2: num(r?.place2, Math.round(gameWin / 2)),
    place3: num(r?.place3, Math.round(gameWin / 5)),
    place4: num(r?.place4, 0),
  };
}

function tournamentStandings(t: TournamentState, stage?: number) {
  const rules = pointRules(t);
  const rows = t.entrants.map((_, index) => ({
    index,
    gameWins: 0,
    seriesWins: 0,
    points: 0,
    gamePoints: 0,
    doubleBonus: 0,
    streakBonus: 0,
    comebackBonus: 0,
    seriesBonus: 0,
    sweepBonus: 0,
    mvpBonus: 0,
    powerCards: 0,
    bestStreak: 0,
  }));
  const bestOf = t.bestOf || 1;
  for (const m of t.matches) {
    if (stage !== undefined && (m.stage ?? 0) !== stage) continue;
    if (t.format === "ffa") {
      // Everyone in one game: placement points 10 / 5 / 2 / 0, last
      // game winner double, win streaks on game winners, MVP on
      // power cards. No series/sweep/comeback in this format.
      const placements = Array.isArray(m.placements) ? m.placements : [];
      const placePoints = [
        rules.gameWin,
        rules.place2,
        rules.place3,
        rules.place4,
      ];
      placements.forEach((places, gameIndex) => {
        places.forEach((entrant, placeIndex) => {
          const row = rows[entrant];
          if (!row) return;
          row.gamePoints += placePoints[placeIndex] ?? 0;
          if (placeIndex === 0) {
            row.gameWins += 1;
            if (gameIndex === bestOf - 1) row.doubleBonus += rules.gameWin;
          }
        });
      });
      let runWinner = -1;
      let runLength = 0;
      for (const winner of m.history ?? []) {
        const row = rows[winner];
        if (!row) continue;
        runLength = winner === runWinner ? runLength + 1 : 1;
        runWinner = winner;
        row.bestStreak = Math.max(row.bestStreak, runLength);
        if (runLength === 2) row.streakBonus += rules.streak2;
        else if (runLength >= 3) row.streakBonus += rules.streak3;
      }
      (m.powerAll ?? []).forEach((count, entrant) => {
        const row = rows[entrant];
        if (row) row.powerCards += count;
      });
      continue;
    }
    const rowA = m.a !== null ? rows[m.a] : undefined;
    const rowB = m.b !== null ? rows[m.b] : undefined;
    if (rowA) {
      rowA.gameWins += m.winsA;
      rowA.powerCards += m.powerA ?? 0;
    }
    if (rowB) {
      rowB.gameWins += m.winsB;
      rowB.powerCards += m.powerB ?? 0;
    }
    const history = Array.isArray(m.history) ? m.history : [];
    if (history.length > 0) {
      let runWinner = -1;
      let runLength = 0;
      history.forEach((winner, gameIndex) => {
        const row = rows[winner];
        if (!row) return;
        row.gamePoints += rules.gameWin;
        // Last game of the series pays double.
        if (gameIndex === bestOf - 1) row.doubleBonus += rules.gameWin;
        runLength = winner === runWinner ? runLength + 1 : 1;
        runWinner = winner;
        row.bestStreak = Math.max(row.bestStreak, runLength);
        if (runLength === 2) row.streakBonus += rules.streak2;
        else if (runLength >= 3) row.streakBonus += rules.streak3;
      });
    }
    // Games recorded before per-game history existed are missing from
    // history but present in winsA/winsB. Their points must stay banked:
    // a win followed by a loss used to drop the winner back to 0 pts
    // because only the newest game was in history.
    const historyWinsA = history.filter((w) => w === m.a).length;
    const historyWinsB = history.filter((w) => w === m.b).length;
    if (rowA)
      rowA.gamePoints += Math.max(0, m.winsA - historyWinsA) * rules.gameWin;
    if (rowB)
      rowB.gamePoints += Math.max(0, m.winsB - historyWinsB) * rules.gameWin;
    const rowW =
      m.status === "done" && m.winner !== null ? rows[m.winner] : undefined;
    if (rowW && m.winner !== null) {
      rowW.seriesWins += 1;
      rowW.seriesBonus += rules.seriesWin;
      const loserWins = m.winner === m.a ? m.winsB : m.winsA;
      if (loserWins === 0 && m.winsA + m.winsB > 1) rowW.sweepBonus += rules.sweep;
      // Comeback: the series winner was behind on games at some point.
      let winsW = 0;
      let winsL = 0;
      let trailed = false;
      for (const winner of history) {
        if (winner === m.winner) winsW += 1;
        else winsL += 1;
        if (winsL > winsW) trailed = true;
      }
      if (trailed) rowW.comebackBonus += rules.comeback;
    }
  }
  // MVP: most power cards (+2/+4) in this stage, at least 3 played.
  const maxPower = Math.max(0, ...rows.map((r) => r.powerCards));
  if (maxPower >= 3) {
    for (const r of rows) if (r.powerCards === maxPower) r.mvpBonus += rules.mvp;
  }
  for (const r of rows) {
    r.points =
      r.gamePoints +
      r.doubleBonus +
      r.streakBonus +
      r.comebackBonus +
      r.seriesBonus +
      r.sweepBonus +
      r.mvpBonus;
  }
  return rows;
}

function rankedStandings(t: TournamentState, stage?: number) {
  return tournamentStandings(t, stage).sort(
    (x, y) =>
      y.points - x.points ||
      y.seriesWins - x.seriesWins ||
      y.gameWins - x.gameWins ||
      x.index - y.index,
  );
}

function advanceBracket(t: TournamentState) {
  if (t.format === "ffa") {
    const match = t.matches[0];
    if (!match) return;
    if ((match.history?.length ?? 0) >= (t.bestOf || 1)) {
      match.status = "done";
      const rows = rankedStandings(t);
      t.champion = rows[0]?.index ?? null;
      t.phase = "finished";
    }
    return;
  }
  // Legacy knockout brackets already in flight finish the old way.
  if (t.matches.some((m) => m.a === null || m.b === null)) {
    const rounds = tournamentRounds(t.size);
    for (const m of t.matches) {
      if (m.status !== "done" || m.winner === null) continue;
      if (m.round === rounds - 1) {
        t.champion = m.winner;
        t.phase = "finished";
        continue;
      }
      const next = t.matches.find(
        (x) => x.round === m.round + 1 && x.slot === Math.floor(m.slot / 2),
      );
      if (!next) continue;
      if (t.size === 3) next.b = m.winner;
      else if (m.slot % 2 === 0) next.a = m.winner;
      else next.b = m.winner;
      if (next.a !== null && next.b !== null && next.status === "waiting")
        next.status = "ready";
    }
    return;
  }
  // League stage: 2 players play 5 games, most points wins. With
  // 3/4 players the top 2/3 qualify into a final stage league, and
  // the final stage points decide the champion. No knockout.
  const stage = t.stage ?? 0;
  const stageMatches = t.matches.filter((m) => (m.stage ?? 0) === stage);
  if (stageMatches.length === 0) return;
  if (!stageMatches.every((m) => m.status === "done")) return;
  if (stage === 0 && t.size > 2) {
    const qualifiers = rankedStandings(t, 0)
      .slice(0, t.size - 1)
      .map((r) => r.index);
    let slot = t.matches.length;
    for (let i = 0; i < qualifiers.length; i++) {
      for (let j = i + 1; j < qualifiers.length; j++) {
        t.matches.push({
          id: `f${slot}`,
          round: 1,
          slot: slot++,
          a: qualifiers[i] ?? null,
          b: qualifiers[j] ?? null,
          winner: null,
          roomCode: null,
          status: "ready",
          winsA: 0,
          winsB: 0,
          stage: 1,
        });
      }
    }
    t.stage = 1;
    return;
  }
  const rows = rankedStandings(t, stage);
  t.champion = rows[0]?.index ?? null;
  t.phase = "finished";
}

async function loadTournament(
  ctx: Ctx,
  code: string,
): Promise<{ row: TournamentRow; t: TournamentState }> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.tournaments)
    .where(eq(schema.tournaments.code, code.toUpperCase()))
    .limit(1);
  const row = rows[0];
  if (!row) throw new Error("টুর্নামেন্ট পাওয়া যায়নি — কোডটা ঠিক আছে তো?");
  const t = JSON.parse(row.state) as TournamentState;
  // Same legacy backfill as rooms: never throw on a missing field.
  t.name ??= "টুর্নামেন্ট";
  t.size = typeof t.size === "number" ? t.size : 4;
  t.phase ??= "open";
  t.entrants = Array.isArray(t.entrants) ? t.entrants : [];
  t.matches = Array.isArray(t.matches) ? t.matches : [];
  t.champion ??= null;
  t.lastBotAdvance ??= 0;
  // Legacy tournaments were single-game matches; keep them that way.
  t.bestOf = t.bestOf === 3 || t.bestOf === 5 ? t.bestOf : 1;
  t.bonusAwarded ??= false;
  t.stage = typeof t.stage === "number" ? t.stage : 0;
  t.pointRules =
    t.pointRules && typeof t.pointRules === "object"
      ? t.pointRules
      : undefined;
  t.format = t.format === "ffa" ? "ffa" : "duel";
  for (const m of t.matches) {
    m.winsA = typeof m.winsA === "number" ? m.winsA : 0;
    m.winsB = typeof m.winsB === "number" ? m.winsB : 0;
    m.stage = typeof m.stage === "number" ? m.stage : 0;
    m.history = Array.isArray(m.history) ? m.history : [];
    m.powerA = typeof m.powerA === "number" ? m.powerA : 0;
    m.powerB = typeof m.powerB === "number" ? m.powerB : 0;
    m.placements = Array.isArray(m.placements) ? m.placements : [];
    m.powerAll = Array.isArray(m.powerAll) ? m.powerAll : [];
  }
  for (const e of t.entrants) e.avatarKey ??= null;
  return { row, t };
}

async function saveTournament(ctx: Ctx, row: TournamentRow, t: TournamentState) {
  const db = ctx.db<typeof schema>();
  // Same optimistic-concurrency guard as rooms: two matches finishing at
  // once must not overwrite each other's bracket result.
  const nextState = JSON.stringify(t);
  const updated = await db
    .update(schema.tournaments)
    .set({ state: nextState, phase: t.phase, updatedAt: new Date() })
    .where(and(eq(schema.tournaments.id, row.id), eq(schema.tournaments.state, row.state)))
    .returning({ id: schema.tournaments.id });
  if (updated.length === 0) throw new Error(CONFLICT_MSG);
  row.state = nextState;
  row.phase = t.phase;
  ctx.invalidateQueries();
}

const tournamentViewSchema = z.object({
  code: z.string(),
  name: z.string(),
  size: z.number(),
  phase: z.enum(["open", "playing", "finished"]),
  isHost: z.boolean(),
  myEntrant: z.number(),
  champion: z.number().nullable(),
  bestOf: z.number(),
  bonusPoints: z.number(),
  stage: z.number(),
  format: z.enum(["duel", "ffa"]),
  pointRules: z.object({
    gameWin: z.number(),
    seriesWin: z.number(),
    championBonus: z.number(),
    streak2: z.number(),
    streak3: z.number(),
    comeback: z.number(),
    sweep: z.number(),
    mvp: z.number(),
    place2: z.number(),
    place3: z.number(),
    place4: z.number(),
  }),
  entrants: z.array(
    z.object({
      index: z.number(),
      name: z.string(),
      avatar: z.string(),
      avatarUrl: z.string().nullable(),
      isBot: z.boolean(),
      isMe: z.boolean(),
      level: z.number(),
      points: z.number(),
      finalPoints: z.number(),
      gameWins: z.number(),
      seriesWins: z.number(),
      trophies: z.number(),
      breakdown: z.object({
        gamePoints: z.number(),
        doubleBonus: z.number(),
        streakBonus: z.number(),
        comebackBonus: z.number(),
        seriesBonus: z.number(),
        sweepBonus: z.number(),
        mvpBonus: z.number(),
        powerCards: z.number(),
        bestStreak: z.number(),
      }),
      // Lifetime record, same opponent-stats sheet as in a room.
      stats: publicStatsSchema.nullable(),
    }),
  ),
  matches: z.array(
    z.object({
      id: z.string(),
      round: z.number(),
      slot: z.number(),
      a: z.number().nullable(),
      b: z.number().nullable(),
      winner: z.number().nullable(),
      roomCode: z.string().nullable(),
      status: z.enum(["waiting", "ready", "playing", "done"]),
      winsA: z.number(),
      winsB: z.number(),
      stage: z.number(),
      history: z.array(z.number()),
      powerA: z.number(),
      powerB: z.number(),
    }),
  ),
});
type TournamentView = z.infer<typeof tournamentViewSchema>;

async function tournamentView(
  ctx: Ctx,
  row: TournamentRow,
  t: TournamentState,
  me: string,
): Promise<TournamentView> {
  const db = ctx.db<typeof schema>();
  const urls = await avatarUrls(ctx, t.entrants.map((e) => e.avatarKey));
  const humanKeys = t.entrants.filter((e) => !e.isBot).map((e) => e.key);
  const statRows = humanKeys.length
    ? await db
        .select()
        .from(schema.playerStats)
        .where(inArray(schema.playerStats.identityKey, humanKeys))
    : [];
  const statsByKey = new Map(statRows.map((r) => [r.identityKey, publicStats(r)]));
  const standings = tournamentStandings(t);
  const finalStandings = tournamentStandings(t, 1);
  const trophyRows = humanKeys.length
    ? await db
        .select()
        .from(schema.tournamentTrophies)
        .where(inArray(schema.tournamentTrophies.identityKey, humanKeys))
    : [];
  const trophyCount = new Map<string, number>();
  for (const r of trophyRows)
    trophyCount.set(r.identityKey, (trophyCount.get(r.identityKey) ?? 0) + 1);
  return {
    code: row.code,
    name: t.name,
    size: t.size,
    phase: t.phase,
    isHost: row.hostKey === me,
    myEntrant: t.entrants.findIndex((e) => e.key === me),
    champion: t.champion,
    bestOf: t.bestOf || 1,
    bonusPoints: pointRules(t).championBonus,
    pointRules: pointRules(t),
    stage: t.stage ?? 0,
    format: t.format === "ffa" ? "ffa" : "duel",
    entrants: t.entrants.map((e, index) => ({
      points: standings[index]?.points ?? 0,
      finalPoints: finalStandings[index]?.points ?? 0,
      gameWins: standings[index]?.gameWins ?? 0,
      seriesWins: standings[index]?.seriesWins ?? 0,
      trophies: e.isBot ? 0 : (trophyCount.get(e.key) ?? 0),
      breakdown: {
        gamePoints: standings[index]?.gamePoints ?? 0,
        doubleBonus: standings[index]?.doubleBonus ?? 0,
        streakBonus: standings[index]?.streakBonus ?? 0,
        comebackBonus: standings[index]?.comebackBonus ?? 0,
        seriesBonus: standings[index]?.seriesBonus ?? 0,
        sweepBonus: standings[index]?.sweepBonus ?? 0,
        mvpBonus: standings[index]?.mvpBonus ?? 0,
        powerCards: standings[index]?.powerCards ?? 0,
        bestStreak: standings[index]?.bestStreak ?? 0,
      },
      index,
      name: e.name,
      avatar: e.avatar,
      avatarUrl: e.avatarKey ? (urls.get(e.avatarKey) ?? null) : null,
      isBot: e.isBot,
      isMe: e.key === me,
      level: e.isBot ? 0 : (statsByKey.get(e.key)?.level.level ?? 1),
      stats: e.isBot ? null : (statsByKey.get(e.key) ?? publicStats(undefined)),
    })),
    matches: t.matches.map((m) => ({
      ...m,
      history: Array.isArray(m.history) ? m.history : [],
      powerA: m.powerA ?? 0,
      powerB: m.powerB ?? 0,
    })),
  };
}

const TOURNAMENT_SETTINGS: Settings = {
  cardsPerPlayer: 7,
  maxPlayers: 2,
  timerSec: 30,
  stacking: true,
  isPublic: false,
  drawUntilPlayable: false,
  unoPenalty: true,
  unoPenaltyOnce: true,
  forcePlay: false,
  wildFourStrict: false,
  botLevel: 2,
  targetScore: 0,
};

// Creates (or returns) the 1v1 room for a ready match, both seats filled.
async function ensureMatchRoom(
  ctx: Ctx,
  tRow: TournamentRow,
  t: TournamentState,
  match: TMatch,
): Promise<{ row: RoomRow; state: GameState }> {
  if (match.roomCode) {
    try {
      return await loadRoom(ctx, match.roomCode);
    } catch {
      match.roomCode = null; // room was cleaned up; recreate below
    }
  }
  const a = match.a !== null ? t.entrants[match.a] : undefined;
  const b = match.b !== null ? t.entrants[match.b] : undefined;
  if (!a || !b || match.a === null || match.b === null)
    throw new Error("ম্যাচের দুই খেলোয়াড় এখনো ঠিক হয়নি");
  const db = ctx.db<typeof schema>();
  const state = newState({ ...TOURNAMENT_SETTINGS });
  for (const e of [a, b]) {
    state.players.push({
      key: e.key,
      name: e.name,
      avatar: e.avatar,
      avatarKey: e.avatarKey,
      isBot: e.isBot,
      left: false,
      hand: [],
      score: 0,
      wins: 0,
      unoArmed: false,
      unoSettled: false,
      shareHandWithPlaced: false,
      place: null,
      roundPoints: 0,
    });
  }
  state.tournament = {
    code: tRow.code,
    matchId: match.id,
    entrants: [match.a, match.b],
    entered: [a.isBot, b.isBot],
    createdAt: Date.now(),
    power: [0, 0],
  };
  startRound(state);
  // Timer starts only when both players have opened the table (bots count
  // as already seated). Until then no deadline, so no timeout can land on
  // a player who has not entered yet.
  if (!(a.isBot && b.isBot)) state.turnDeadline = null;
  const hostKey = !a.isBot ? a.key : !b.isBot ? b.key : tRow.hostKey;
  let row: RoomRow | undefined;
  for (let attempt = 0; attempt < 8 && !row; attempt++) {
    const inserted = await db
      .insert(schema.rooms)
      .values({
        code: makeCode(),
        hostKey,
        phase: state.phase,
        isPublic: 0,
        state: JSON.stringify(state),
      })
      .onConflictDoNothing()
      .returning();
    row = inserted[0];
  }
  if (!row) throw new Error("ম্যাচের রুম তৈরি করা গেল না, আবার চেষ্টা করো");
  match.roomCode = row.code;
  match.status = "playing";
  await saveTournament(ctx, tRow, t);
  await saveRoom(ctx, row, state);
  return { row, state };
}

// One finished game inside a match series. The match only ends when a
// player reaches the wins needed (best-of 1/3/5); until then the next
// game gets a fresh room and the scoreboard carries over.
function recordMatchGame(
  t: TournamentState,
  match: TMatch,
  winnerEntrant: number | null,
  power?: number[],
) {
  if (winnerEntrant === null || match.status === "done") return;
  if (winnerEntrant === match.a) match.winsA += 1;
  else if (winnerEntrant === match.b) match.winsB += 1;
  else return;
  match.history = [...(match.history ?? []), winnerEntrant];
  if (power) {
    match.powerA = (match.powerA ?? 0) + (power[0] ?? 0);
    match.powerB = (match.powerB ?? 0) + (power[1] ?? 0);
  }
  // Points format: every game in the series is played (2 players =
  // 5 games), total points decide — no early clinch.
  if (match.winsA + match.winsB >= (t.bestOf || 1)) {
    match.winner =
      match.winsA === match.winsB
        ? winnerEntrant
        : match.winsA > match.winsB
          ? match.a
          : match.b;
    match.status = "done";
    advanceBracket(t);
  } else {
    match.status = "ready";
    match.roomCode = null;
  }
}

// Champion bonus: paid once, into lifetime + daily points.
async function awardChampionBonus(ctx: Ctx, t: TournamentState, code?: string) {
  if (t.champion === null || t.bonusAwarded) return;
  const champ = t.entrants[t.champion];
  t.bonusAwarded = true;
  if (!champ || champ.isBot) return;
  const player = {
    key: champ.key,
    name: champ.name,
    avatar: champ.avatar,
    avatarKey: champ.avatarKey,
    isBot: false,
    left: false,
    hand: [],
    score: 0,
    wins: 0,
    unoArmed: false,
    unoSettled: false,
    shareHandWithPlaced: false,
    place: null,
    roundPoints: 0,
  } as Player;
  await bumpPlayerStats(ctx, player, {
    wins: 0,
    games: 0,
    abandoned: 0,
    points: pointRules(t).championBonus,
  });
  await recordDaily(ctx, player, {
    wins: 0,
    games: 0,
    points: pointRules(t).championBonus,
  });
  // Trophy shelf: one championship row, never double-awarded.
  if (code) {
    const db = ctx.db<typeof schema>();
    await db
      .insert(schema.tournamentTrophies)
      .values({
        identityKey: champ.key,
        tournamentCode: code,
        title: t.name,
        points: tournamentStandings(t)[t.champion]?.points ?? 0,
      })
      .onConflictDoNothing();
  }
}

// FFA format: every entrant seated in ONE room, playing a series of
// games together on the same board.
async function ensureFfaRoom(
  ctx: Ctx,
  tRow: TournamentRow,
  t: TournamentState,
  match: TMatch,
): Promise<{ row: RoomRow; state: GameState }> {
  if (match.roomCode) {
    try {
      return await loadRoom(ctx, match.roomCode);
    } catch {
      match.roomCode = null;
    }
  }
  const db = ctx.db<typeof schema>();
  const state = newState({
    ...TOURNAMENT_SETTINGS,
    maxPlayers: t.entrants.length,
  });
  for (const e of t.entrants) {
    state.players.push({
      key: e.key,
      name: e.name,
      avatar: e.avatar,
      avatarKey: e.avatarKey,
      isBot: e.isBot,
      left: false,
      hand: [],
      score: 0,
      wins: 0,
      unoArmed: false,
      unoSettled: false,
      shareHandWithPlaced: false,
      place: null,
      roundPoints: 0,
    });
  }
  state.tournament = {
    code: tRow.code,
    matchId: match.id,
    entrants: t.entrants.map((_, i) => i),
    entered: t.entrants.map((e) => e.isBot),
    createdAt: Date.now(),
    power: t.entrants.map(() => 0),
  };
  startRound(state);
  if (!t.entrants.every((e) => e.isBot)) state.turnDeadline = null;
  let row: RoomRow | undefined;
  for (let attempt = 0; attempt < 8 && !row; attempt++) {
    const inserted = await db
      .insert(schema.rooms)
      .values({
        code: makeCode(),
        hostKey: tRow.hostKey,
        phase: state.phase,
        isPublic: 0,
        state: JSON.stringify(state),
      })
      .onConflictDoNothing()
      .returning();
    row = inserted[0];
  }
  if (!row) throw new Error("ম্যাচের রুম তৈরি করা গেল না, আবার চেষ্টা করো");
  match.roomCode = row.code;
  match.status = "playing";
  await saveTournament(ctx, tRow, t);
  await saveRoom(ctx, row, state);
  return { row, state };
}

// One finished FFA game: record finishing places + power cards.
function recordFfaGame(t: TournamentState, match: TMatch, state: GameState) {
  if (match.status === "done" || !state.tournament) return;
  const places = state.players
    .map((player, seat) => ({
      entrant: state.tournament?.entrants[seat] ?? seat,
      place: player.place ?? 99,
    }))
    .sort((x, y) => x.place - y.place)
    .map((x) => x.entrant);
  match.placements = [...(match.placements ?? []), places];
  match.history = [...(match.history ?? []), places[0] ?? 0];
  const powerAll = [...(match.powerAll ?? [])];
  (state.tournament.power ?? []).forEach((count, seat) => {
    const entrant = state.tournament?.entrants[seat] ?? seat;
    powerAll[entrant] = (powerAll[entrant] ?? 0) + count;
  });
  match.powerAll = powerAll;
  if ((match.history?.length ?? 0) >= (t.bestOf || 1)) {
    advanceBracket(t);
  } else {
    match.status = "ready";
    match.roomCode = null;
  }
}

// Called from saveRoom after a finished tournament match commits (the
// tournamentRecorded flag is already persisted with the room). Retries on
// bracket conflicts so simultaneous match finishes both land.
async function recordTournamentWinner(ctx: Ctx, state: GameState) {
  if (state.phase !== "finished" || !state.tournament || state.winnerSeat === null)
    return;
  const winnerEntrant = state.tournament.entrants[state.winnerSeat] ?? null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const { row, t } = await loadTournament(ctx, state.tournament.code);
      const match = t.matches.find((m) => m.id === state.tournament?.matchId);
      if (!match || match.status === "done") return;
      if (t.format === "ffa") recordFfaGame(t, match, state);
      else recordMatchGame(t, match, winnerEntrant, state.tournament.power);
      await awardChampionBonus(ctx, t, row.code);
      await saveTournament(ctx, row, t);
      return;
    } catch (e) {
      if (e instanceof Error && e.message === CONFLICT_MSG) continue;
      return; // Tournament already gone; the room result still stands.
    }
  }
}

// Marks a tournament player as seated at the match table. Once both seats
// are in, the turn timer starts. Returns true when the state changed and
// needs saving. Legacy match rooms without entered[] count as both seated.
function markTournamentEntered(state: GameState, me: string): boolean {
  if (!state.tournament?.entered || state.phase !== "playing") return false;
  const seat = state.players.findIndex((p) => p.key === me);
  if (seat < 0 || state.tournament.entered[seat]) return false;
  state.tournament.entered[seat] = true;
  if (state.tournament.entered.every(Boolean) && state.turnDeadline === null)
    setDeadline(state);
  return true;
}

// Drives bot-vs-bot matches a few moves at a time so viewers can watch the
// bracket fill in. Human matches are driven from their own room screen.
async function advanceTournamentBots(ctx: Ctx, tRow: TournamentRow, t: TournamentState) {
  if (t.phase !== "playing") return;
  const now = Date.now();
  if (now - t.lastBotAdvance < 900) return;
  let touched = false;
  if (t.format === "ffa") {
    const match = t.matches[0];
    if (match && match.status === "playing" && match.roomCode) {
      try {
        const { row, state } = await loadRoom(ctx, match.roomCode);
        if (state.phase === "finished" && state.winnerSeat !== null) {
          recordFfaGame(t, match, state);
          await awardChampionBonus(ctx, t, tRow.code);
          t.lastBotAdvance = now;
          await saveTournament(ctx, tRow, t);
          return;
        }
        if (state.phase === "playing") {
          let moves = 0;
          while (
            state.phase === "playing" &&
            moves < 4 &&
            state.players[state.turn] &&
            botControlled(state, state.players[state.turn] as Player)
          ) {
            botMove(state);
            moves += 1;
          }
          if (
            moves === 0 &&
            state.turnDeadline !== null &&
            now > state.turnDeadline
          ) {
            applyTimeout(state);
            moves = 1;
          }
          if (moves > 0) {
            await saveRoom(ctx, row, state);
            t.lastBotAdvance = now;
            try {
              await saveTournament(ctx, tRow, t);
            } catch {
              /* room result committed; next poll reconciles */
            }
          }
        }
      } catch {
        /* next poll retries */
      }
    }
    return;
  }
  for (const match of t.matches) {
    if (match.a === null || match.b === null || match.status === "done") continue;
    const a = t.entrants[match.a];
    const b = t.entrants[match.b];
    const botVsBot = !!a?.isBot && !!b?.isBot;
    if (match.status === "ready") {
      if (!botVsBot) continue;
      try {
        await ensureMatchRoom(ctx, tRow, t, match);
        touched = true;
      } catch {
        /* a concurrent poll may have created it; next poll reconciles */
      }
      continue;
    }
    if (match.status === "playing" && match.roomCode) {
      try {
        const { row, state } = await loadRoom(ctx, match.roomCode);
        if (state.phase === "finished" && state.winnerSeat !== null) {
          // Reconcile: the room finished but the bracket never recorded it
          // (a save raced or failed) — record it now so the bracket can
          // never stall on a finished match.
          recordMatchGame(
            t,
            match,
            state.tournament?.entrants[state.winnerSeat] ?? null,
            state.tournament?.power,
          );
          await awardChampionBonus(ctx, t, tRow.code);
          touched = true;
          continue;
        }
        if (state.phase !== "playing") continue;
        let moves = 0;
        if (botVsBot) {
          while (
            state.phase === "playing" &&
            moves < 4 &&
            state.players[state.turn] &&
            botControlled(state, state.players[state.turn] as Player)
          ) {
            botMove(state);
            moves += 1;
          }
        } else if (
          (state.turnDeadline !== null && now > state.turnDeadline) ||
          // Anti-stall grace: if a player still has not opened the table
          // 3 minutes after the match room was created, timeouts begin so
          // the bracket cannot wait forever. Before that, a player who
          // has not entered yet never loses a turn.
          (state.turnDeadline === null &&
            state.tournament?.entered &&
            !state.tournament.entered.every(Boolean) &&
            now - (state.tournament.createdAt ?? now) > 180_000)
        ) {
          // Human match nobody is watching (both left the room screen):
          // resolve the expired turn so the bracket keeps moving instead
          // of waiting forever.
          applyTimeout(state);
          moves = 1;
        }
        if (moves > 0) {
          await saveRoom(ctx, row, state);
          touched = true;
        }
      } catch (e) {
        if (e instanceof Error && e.message === CONFLICT_MSG) continue;
        if (!botVsBot) continue;
        match.roomCode = null;
        match.status = "ready";
        touched = true;
      }
    }
  }
  if (touched) {
    t.lastBotAdvance = now;
    // Reload bracket state: saveRoom may have recorded a winner into it,
    // and our in-memory copy may be stale. Merge: keep any match result
    // we just reconciled that the fresh copy does not have yet.
    try {
      const fresh = await loadTournament(ctx, tRow.code);
      for (const m of t.matches) {
        const fm = fresh.t.matches.find((x) => x.id === m.id);
        if (fm && (m.winsA + m.winsB) > (fm.winsA + fm.winsB)) {
          fm.winsA = m.winsA;
          fm.winsB = m.winsB;
          fm.history = m.history;
          fm.powerA = m.powerA;
          fm.powerB = m.powerB;
          fm.placements = m.placements;
          fm.powerAll = m.powerAll;
          fm.winner = m.winner;
          fm.status = m.status;
          if (m.status === "ready") fm.roomCode = null;
        }
        if (m.status === "done" && fm && fm.status !== "done") {
          fm.winner = m.winner;
          fm.status = "done";
        }
        if (fm && !fm.roomCode && m.roomCode) {
          fm.roomCode = m.roomCode;
          if (fm.status === "ready") fm.status = "playing";
        }
      }
      advanceBracket(fresh.t);
      await awardChampionBonus(ctx, fresh.t, fresh.row.code);
      fresh.t.lastBotAdvance = now;
      await saveTournament(ctx, fresh.row, fresh.t);
      Object.assign(t, fresh.t);
      tRow.state = fresh.row.state;
    } catch {
      /* next poll retries; room results are already committed */
    }
  }
}

// ---------------------------------------------------------------- web push
// Real Web Push (RFC 8291/8292) with WebCrypto only, so a friend invite
// reaches the phone even when the game is fully closed. The VAPID
// keypair is generated once and kept in server_config. Everything here
// is best-effort: a failed push never fails the invite itself.

// The server tsconfig has no DOM lib; these mirror the WebCrypto shapes.
// Cast target for WebCrypto byte args (the DOM BufferSource name is
// not in this tsconfig's lib, but Uint8Array is what we pass at runtime).
type WebCryptoBytes = never;
interface VapidPrivateJwk {
  kty?: string;
  crv?: string;
  x?: string;
  y?: string;
  d?: string;
}

function b64urlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as WebCryptoBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", cryptoKey, data as WebCryptoBytes),
  );
}

async function hkdfExpand(
  prk: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const out: Uint8Array[] = [];
  let previous: Uint8Array = new Uint8Array(0);
  let produced = 0;
  for (let counter = 1; produced < length; counter++) {
    previous = await hmacSha256(
      prk,
      concatBytes(previous, info, new Uint8Array([counter])),
    );
    out.push(previous);
    produced += previous.length;
  }
  return concatBytes(...out).slice(0, length);
}

interface VapidKeys {
  publicKey: string; // base64url raw uncompressed P-256 point
  privateJwk: VapidPrivateJwk;
}

async function getVapidKeys(ctx: Ctx): Promise<VapidKeys> {
  const db = ctx.db<typeof schema>();
  const read = async (): Promise<VapidKeys | null> => {
    const rows = await db
      .select()
      .from(schema.serverConfig)
      .where(eq(schema.serverConfig.key, "vapid"))
      .limit(1);
    if (!rows[0]) return null;
    try {
      return JSON.parse(rows[0].value) as VapidKeys;
    } catch {
      return null;
    }
  };
  const existing = await read();
  if (existing) return existing;
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const rawPublic = concatBytes(
    new Uint8Array([4]),
    b64urlDecode(jwk.x ?? ""),
    b64urlDecode(jwk.y ?? ""),
  );
  const keys: VapidKeys = {
    publicKey: b64urlEncode(rawPublic),
    privateJwk: jwk as VapidPrivateJwk,
  };
  await db
    .insert(schema.serverConfig)
    .values({ key: "vapid", value: JSON.stringify(keys) })
    .onConflictDoNothing();
  return (await read()) ?? keys;
}

async function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
): Promise<string> {
  const aud = new URL(endpoint).origin;
  const header = b64urlEncode(
    new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const payload = b64urlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        aud,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: "mailto:uno-multiplayer@example.com",
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    keys.privateJwk as never,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      privateKey,
      new TextEncoder().encode(signingInput) as WebCryptoBytes,
    ),
  );
  return `vapid t=${signingInput}.${b64urlEncode(signature)}, k=${keys.publicKey}`;
}

// RFC 8291 aes128gcm payload encryption for one subscription.
async function encryptPushPayload(
  subscription: { p256dh: string; auth: string },
  plaintext: string,
): Promise<Uint8Array> {
  const clientPublic = b64urlDecode(subscription.p256dh);
  const authSecret = b64urlDecode(subscription.auth);
  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const serverPublic = new Uint8Array(
    await crypto.subtle.exportKey("raw", ephemeral.publicKey),
  );
  const clientKey = await crypto.subtle.importKey(
    "raw",
    clientPublic as WebCryptoBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: clientKey },
      ephemeral.privateKey,
      256,
    ),
  );
  const encoder = new TextEncoder();
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concatBytes(
    encoder.encode("WebPush: info\0"),
    clientPublic,
    serverPublic,
  );
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, ikm);
  const cek = await hkdfExpand(prk, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, encoder.encode("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey(
    "raw",
    cek as WebCryptoBytes,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
  const padded = concatBytes(encoder.encode(plaintext), new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce as WebCryptoBytes },
      aesKey,
      padded as WebCryptoBytes,
    ),
  );
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concatBytes(
    salt,
    recordSize,
    new Uint8Array([serverPublic.length]),
    serverPublic,
    ciphertext,
  );
}

// Push endpoints are caller-supplied URLs the server later POSTs to, so
// only real browser push services over HTTPS are accepted — anything
// else (internal addresses, arbitrary hosts) is refused, on save and
// again on send.
function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== "443") return false;
  const host = url.hostname.toLowerCase();
  return (
    host === "fcm.googleapis.com" ||
    host === "web.push.apple.com" ||
    host.endsWith(".push.apple.com") ||
    host.endsWith(".push.services.mozilla.com") ||
    host.endsWith(".notify.windows.com")
  );
}

async function sendWebPushToUser(
  ctx: Ctx,
  identityKey: string,
  payload: { title: string; body: string; inviteId: number | null },
): Promise<void> {
  try {
    const db = ctx.db<typeof schema>();
    const subs = await db
      .select()
      .from(schema.pushSubscriptions)
      .where(eq(schema.pushSubscriptions.identityKey, identityKey));
    if (subs.length === 0) return;
    const keys = await getVapidKeys(ctx);
    const text = JSON.stringify(payload);
    await Promise.all(
      subs.map(async (sub) => {
        if (!isAllowedPushEndpoint(sub.endpoint)) {
          await db
            .delete(schema.pushSubscriptions)
            .where(eq(schema.pushSubscriptions.id, sub.id));
          return;
        }
        try {
          const body = await encryptPushPayload(sub, text);
          const response = await fetch(sub.endpoint, {
            method: "POST",
            headers: {
              Authorization: await vapidAuthorization(sub.endpoint, keys),
              "Content-Encoding": "aes128gcm",
              "Content-Type": "application/octet-stream",
              TTL: "600",
              Urgency: "high",
            },
            body: body as unknown as NonNullable<RequestInit["body"]>,
            signal: AbortSignal.timeout(6000),
            // Never follow a redirect off the allowlisted push host.
            redirect: "manual",
          });
          // 401/403 = the subscription was made under a different
          // VAPID key (the standalone server's database — and with it
          // the keypair — is wiped on restart). The row can never
          // deliver again; the client re-subscribes under the current
          // key on its next visit.
          if (
            response.status === 401 ||
            response.status === 403 ||
            response.status === 404 ||
            response.status === 410
          ) {
            await db
              .delete(schema.pushSubscriptions)
              .where(eq(schema.pushSubscriptions.id, sub.id));
          }
        } catch {
          /* dead endpoint or no egress — in-app banner still covers it */
        }
      }),
    );
  } catch {
    /* push is best-effort */
  }
}

// ---------------------------------------------------------------- FCM push
// The Android APK is a WebView: it has no Notification API and no
// PushManager, so Web Push above can never reach it — with the game
// closed there was simply no path for an invite to arrive. The app
// registers with Firebase Cloud Messaging instead and hands its
// registration token to the page (window.UnoAndroid bridge), the page
// saves it via saveFcmToken, and invites are sent here through the
// FCM HTTP v1 API. The service-account credential is injected by the
// standalone (Render) server from its secret file / env — it is never
// in this code and never reaches the client. Without it (Muse Space)
// this quietly does nothing.

interface FcmServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKeyPem: string;
}

async function fcmServiceAccount(
  ctx: Ctx,
): Promise<FcmServiceAccount | null> {
  let raw = (ctx as { fcmServiceAccount?: unknown }).fcmServiceAccount;
  if (!raw || typeof raw !== "object") {
    // Muse Space: the owner saves the service-account JSON once via
    // setFcmServiceAccount; it lives only in server_config and is
    // never returned to any client.
    try {
      const db = ctx.db<typeof schema>();
      const row = (
        await db
          .select()
          .from(schema.serverConfig)
          .where(eq(schema.serverConfig.key, "fcm_service_account"))
          .limit(1)
      )[0];
      if (row?.value) raw = JSON.parse(row.value) as unknown;
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object") return null;
  const sa = raw as Record<string, unknown>;
  const projectId = sa.project_id;
  const clientEmail = sa.client_email;
  const privateKey = sa.private_key;
  if (
    typeof projectId !== "string" ||
    !/^[a-z0-9-]+$/.test(projectId) ||
    typeof clientEmail !== "string" ||
    !clientEmail.includes("@") ||
    typeof privateKey !== "string" ||
    !privateKey.includes("BEGIN PRIVATE KEY")
  )
    return null;
  return { projectId, clientEmail, privateKeyPem: privateKey };
}

let fcmTokenCache: { token: string; expiresAt: number; email: string } | null =
  null;
// A broken credential / dead egress must not make every invite wait
// on Google: remember a failed token exchange for a minute.
let fcmTokenFailureUntil = 0;

async function fcmAccessToken(sa: FcmServiceAccount): Promise<string | null> {
  if (
    fcmTokenCache &&
    fcmTokenCache.email === sa.clientEmail &&
    fcmTokenCache.expiresAt > Date.now() + 60_000
  )
    return fcmTokenCache.token;
  if (Date.now() < fcmTokenFailureUntil) return null;
  try {
    const now = Math.floor(Date.now() / 1000);
    const header = b64urlEncode(
      new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })),
    );
    const claims = b64urlEncode(
      new TextEncoder().encode(
        JSON.stringify({
          iss: sa.clientEmail,
          scope: "https://www.googleapis.com/auth/firebase.messaging",
          aud: "https://oauth2.googleapis.com/token",
          iat: now,
          exp: now + 3600,
        }),
      ),
    );
    const signingInput = `${header}.${claims}`;
    const der = b64urlDecode(
      sa.privateKeyPem
        .replace(/-----BEGIN PRIVATE KEY-----/, "")
        .replace(/-----END PRIVATE KEY-----/, "")
        .replace(/\s+/g, "")
        .replace(/\+/g, "-")
        .replace(/\//g, "_"),
    );
    const key = await crypto.subtle.importKey(
      "pkcs8",
      der as WebCryptoBytes,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = new Uint8Array(
      await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        key,
        new TextEncoder().encode(signingInput) as WebCryptoBytes,
      ),
    );
    const assertion = `${signingInput}.${b64urlEncode(signature)}`;
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      fcmTokenFailureUntil = Date.now() + 60_000;
      return null;
    }
    const data = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;
    fcmTokenCache = {
      token: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
      email: sa.clientEmail,
    };
    return data.access_token;
  } catch {
    fcmTokenFailureUntil = Date.now() + 60_000;
    return null;
  }
}

async function sendFcmToUser(
  ctx: Ctx,
  identityKey: string,
  payload: { title: string; body: string; inviteId: number | null },
): Promise<void> {
  try {
    const sa = await fcmServiceAccount(ctx);
    if (!sa) return;
    const db = ctx.db<typeof schema>();
    const rows = await db
      .select()
      .from(schema.fcmTokens)
      .where(eq(schema.fcmTokens.identityKey, identityKey));
    if (rows.length === 0) return;
    const accessToken = await fcmAccessToken(sa);
    if (!accessToken) return;
    await Promise.all(
      rows.map(async (row) => {
        try {
          const response = await fetch(
            `https://fcm.googleapis.com/v1/projects/${sa.projectId}/messages:send`,
            {
              method: "POST",
              headers: {
                authorization: `Bearer ${accessToken}`,
                "content-type": "application/json",
              },
              body: JSON.stringify({
                message: {
                  token: row.token,
                  // A notification payload is what Android displays
                  // while the app is backgrounded or fully closed;
                  // data carries the invite so a tap can join.
                  notification: { title: payload.title, body: payload.body },
                  data: {
                    inviteId:
                      payload.inviteId !== null ? String(payload.inviteId) : "",
                    type: payload.inviteId !== null ? "invite" : "friend",
                  },
                  android: {
                    priority: "HIGH",
                    ttl: "600s",
                    notification: {
                      channel_id: "uno_invites",
                      tag:
                        payload.inviteId !== null
                          ? `uno-invite-${payload.inviteId}`
                          : "uno-friend",
                    },
                  },
                },
              }),
              signal: AbortSignal.timeout(5000),
            },
          );
          if (response.status === 404 || response.status === 400) {
            // UNREGISTERED / invalid token: the app was uninstalled
            // or its token rotated. Drop it so it stops being tried.
            const text = await response.text().catch(() => "");
            if (/UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT/i.test(text))
              await db
                .delete(schema.fcmTokens)
                .where(eq(schema.fcmTokens.id, row.id));
          }
        } catch {
          /* dead token or no egress — in-app banner still covers it */
        }
      }),
    );
  } catch {
    /* push is best-effort */
  }
}

// One call for every closed-app path: browser/PWA via Web Push,
// Android app via FCM. Both are best-effort and never fail the invite.
async function sendPushToUser(
  ctx: Ctx,
  identityKey: string,
  payload: { title: string; body: string; inviteId: number | null },
): Promise<void> {
  await Promise.all([
    sendWebPushToUser(ctx, identityKey, payload),
    sendFcmToUser(ctx, identityKey, payload),
  ]);
}

// ------------------------------------------------------- Google account
// Optional Gmail sign-in so one player's data (stats, friends,
// profile, photo) follows them across devices. The client obtains a
// Google ID token (Google Identity Services in a browser/PWA, or the
// Android app's native sign-in handing the token to the page); this
// server verifies it properly — RS256 signature against Google's
// JWKS, issuer, audience (our OAuth client ID) and expiry — and only
// then links/returns the game identity that Google account owns.
// No password, no client secret, and the token is never stored.
// The OAuth client ID comes from the standalone server's
// GOOGLE_CLIENT_ID env var (see render-deploy/README.md) or, in the
// Muse Space, from server_config via the owner-only
// setGoogleClientId action. Without one, account sign-in reports
// itself unconfigured and guest play is unchanged. Owner/peer viewers
// already have a persistent Muse identity; Gmail sign-in is for
// guest players opening the game in an Android or desktop browser.

const GOOGLE_CLIENT_ID_RE = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/;

async function googleClientId(ctx: Ctx): Promise<string | null> {
  const raw = (ctx as { googleClientId?: unknown }).googleClientId;
  if (typeof raw === "string" && GOOGLE_CLIENT_ID_RE.test(raw.trim()))
    return raw.trim();
  // Muse Space: no env injection, so the owner saves the OAuth web
  // client ID once (setGoogleClientId) and it lives in server_config.
  // The client ID is public by design — it ships to every browser that
  // renders the sign-in button; the secret never exists here.
  try {
    const db = ctx.db<typeof schema>();
    const row = (
      await db
        .select()
        .from(schema.serverConfig)
        .where(eq(schema.serverConfig.key, "google_client_id"))
        .limit(1)
    )[0];
    if (row) {
      const value = row.value.trim();
      return GOOGLE_CLIENT_ID_RE.test(value) ? value : null;
    }
    // The owner's own OAuth web client ID, provided by the owner for
    // this game (public by design — it ships to every browser). An
    // owner-saved value above overrides it; saving an empty string
    // turns Gmail sign-in off again.
    return "508990332468-qbv7pt4oid90a2ijo6fdecqb110gh9on.apps.googleusercontent.com";
  } catch {
    return null;
  }
}

interface GoogleClaims {
  sub: string;
  email: string;
  name: string;
  picture: string | null;
}

let googleJwksCache: { keys: Record<string, unknown>[]; expiresAt: number } | null =
  null;

async function verifyGoogleIdToken(
  idToken: string,
  clientId: string,
): Promise<GoogleClaims> {
  const fail = () => {
    throw new Error("Gmail দিয়ে ঢোকা গেল না — আবার চেষ্টা করো");
  };
  const parts = idToken.split(".");
  if (parts.length !== 3) fail();
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  let header: { alg?: unknown; kid?: unknown };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlDecode(headerPart)));
    payload = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadPart)));
  } catch {
    fail();
    throw new Error("unreachable");
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") fail();

  if (!googleJwksCache || googleJwksCache.expiresAt < Date.now()) {
    const response = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (!response?.ok) fail();
    const data = (await response!.json().catch(() => null)) as {
      keys?: Record<string, unknown>[];
    } | null;
    if (!data?.keys?.length) fail();
    googleJwksCache = { keys: data!.keys!, expiresAt: Date.now() + 60 * 60 * 1000 };
  }
  const jwk = googleJwksCache!.keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    googleJwksCache = null; // key rotated — refetch next attempt
    fail();
  }
  let valid = false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: jwk!.n, e: jwk!.e } as never,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      b64urlDecode(signaturePart) as WebCryptoBytes,
      new TextEncoder().encode(`${headerPart}.${payloadPart}`) as WebCryptoBytes,
    );
  } catch {
    valid = false;
  }
  if (!valid) fail();

  const nowSec = Math.floor(Date.now() / 1000);
  const aud = payload.aud;
  const audOk = aud === clientId || (Array.isArray(aud) && aud.includes(clientId));
  if (
    (payload.iss !== "accounts.google.com" &&
      payload.iss !== "https://accounts.google.com") ||
    !audOk ||
    typeof payload.exp !== "number" ||
    payload.exp <= nowSec ||
    typeof payload.sub !== "string" ||
    !payload.sub ||
    typeof payload.email !== "string" ||
    !payload.email.includes("@") ||
    payload.email_verified !== true
  )
    fail();
  return {
    sub: payload.sub as string,
    email: payload.email as string,
    name: typeof payload.name === "string" ? payload.name.slice(0, 80) : "",
    picture:
      typeof payload.picture === "string" &&
      payload.picture.startsWith("https://")
        ? payload.picture.slice(0, 500)
        : null,
  };
}

// Fold a guest identity's saved data into the account identity when
// signing in on a device that already played as a guest, so nothing
// (stats, friends, chats, notification tokens) is silently lost.
async function mergeIdentityInto(
  ctx: Ctx,
  fromKey: string,
  toKey: string,
): Promise<void> {
  if (fromKey === toKey) return;
  const db = ctx.db<typeof schema>();

  const fromStats = (
    await db
      .select()
      .from(schema.playerStats)
      .where(eq(schema.playerStats.identityKey, fromKey))
      .limit(1)
  )[0];
  if (fromStats) {
    const toStats = (
      await db
        .select()
        .from(schema.playerStats)
        .where(eq(schema.playerStats.identityKey, toKey))
        .limit(1)
    )[0];
    if (toStats) {
      await db
        .update(schema.playerStats)
        .set({
          wins: toStats.wins + fromStats.wins,
          games: toStats.games + fromStats.games,
          abandoned: toStats.abandoned + fromStats.abandoned,
          points: toStats.points + fromStats.points,
          updatedAt: new Date(),
        })
        .where(eq(schema.playerStats.identityKey, toKey));
      await db
        .delete(schema.playerStats)
        .where(eq(schema.playerStats.identityKey, fromKey));
    } else {
      await db
        .update(schema.playerStats)
        .set({ identityKey: toKey, updatedAt: new Date() })
        .where(eq(schema.playerStats.identityKey, fromKey));
    }
  }

  const fromDaily = await db
    .select()
    .from(schema.dailyStats)
    .where(eq(schema.dailyStats.identityKey, fromKey));
  for (const row of fromDaily) {
    const existing = (
      await db
        .select()
        .from(schema.dailyStats)
        .where(
          and(
            eq(schema.dailyStats.identityKey, toKey),
            eq(schema.dailyStats.day, row.day),
          ),
        )
        .limit(1)
    )[0];
    if (existing) {
      await db
        .update(schema.dailyStats)
        .set({
          wins: existing.wins + row.wins,
          games: existing.games + row.games,
          points: existing.points + row.points,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(schema.dailyStats.identityKey, toKey),
            eq(schema.dailyStats.day, row.day),
          ),
        );
      await db
        .delete(schema.dailyStats)
        .where(
          and(
            eq(schema.dailyStats.identityKey, fromKey),
            eq(schema.dailyStats.day, row.day),
          ),
        );
    } else {
      await db
        .update(schema.dailyStats)
        .set({ identityKey: toKey, updatedAt: new Date() })
        .where(
          and(
            eq(schema.dailyStats.identityKey, fromKey),
            eq(schema.dailyStats.day, row.day),
          ),
        );
    }
  }

  // Friendships: re-point, dropping self-links and duplicates.
  const links = await db
    .select()
    .from(schema.friendships)
    .where(
      or(
        eq(schema.friendships.requesterKey, fromKey),
        eq(schema.friendships.addresseeKey, fromKey),
        eq(schema.friendships.requesterKey, toKey),
        eq(schema.friendships.addresseeKey, toKey),
      ),
    );
  const seenPairs = new Set<string>();
  for (const link of links) {
    const requester = link.requesterKey === fromKey ? toKey : link.requesterKey;
    const addressee = link.addresseeKey === fromKey ? toKey : link.addresseeKey;
    const pair = [requester, addressee].sort().join("|");
    if (requester === addressee || seenPairs.has(pair)) {
      await db.delete(schema.friendships).where(eq(schema.friendships.id, link.id));
      continue;
    }
    seenPairs.add(pair);
    if (requester !== link.requesterKey || addressee !== link.addresseeKey) {
      await db
        .update(schema.friendships)
        .set({ requesterKey: requester, addresseeKey: addressee, updatedAt: new Date() })
        .where(eq(schema.friendships.id, link.id));
    }
  }

  await db
    .update(schema.privateMessages)
    .set({ fromKey: toKey })
    .where(eq(schema.privateMessages.fromKey, fromKey));
  await db
    .update(schema.privateMessages)
    .set({ toKey: toKey })
    .where(eq(schema.privateMessages.toKey, fromKey));
  await db
    .update(schema.gameInvites)
    .set({ fromKey: toKey })
    .where(eq(schema.gameInvites.fromKey, fromKey));
  await db
    .update(schema.gameInvites)
    .set({ toKey: toKey })
    .where(eq(schema.gameInvites.toKey, fromKey));
  await db
    .update(schema.pushSubscriptions)
    .set({ identityKey: toKey, updatedAt: new Date() })
    .where(eq(schema.pushSubscriptions.identityKey, fromKey));
  await db
    .update(schema.fcmTokens)
    .set({ identityKey: toKey, updatedAt: new Date() })
    .where(eq(schema.fcmTokens.identityKey, fromKey));
  // Carry the guest photo over if the account profile has none —
  // otherwise signing in with Gmail made the saved photo vanish.
  const fromProfile = (
    await db
      .select()
      .from(schema.playerProfiles)
      .where(eq(schema.playerProfiles.identityKey, fromKey))
      .limit(1)
  )[0];
  if (fromProfile?.avatarKey) {
    const toProfile = (
      await db
        .select()
        .from(schema.playerProfiles)
        .where(eq(schema.playerProfiles.identityKey, toKey))
        .limit(1)
    )[0];
    if (toProfile && !toProfile.avatarKey) {
      await db
        .update(schema.playerProfiles)
        .set({ avatarKey: fromProfile.avatarKey, updatedAt: new Date() })
        .where(eq(schema.playerProfiles.identityKey, toKey));
    }
  }
  // The account identity keeps its own profile/public ID; the guest
  // profile row goes away (its data above already moved).
  await db
    .delete(schema.playerProfiles)
    .where(eq(schema.playerProfiles.identityKey, fromKey));
  // Championship trophies follow the account too.
  await db
    .update(schema.tournamentTrophies)
    .set({ identityKey: toKey })
    .where(eq(schema.tournamentTrophies.identityKey, fromKey));
}

// ---------------------------------------------------------------- friends

type Relation = "friend" | "pending_out" | "pending_in" | "none";
type ProfileRow = typeof schema.playerProfiles.$inferSelect;

const friendPersonSchema = z.object({
  publicId: z.string(),
  name: z.string(),
  avatar: z.string(),
  avatarUrl: z.string().nullable(),
  level: z.number(),
  online: z.boolean(),
  // Seated in a game that is running right now ("খেলছে" status).
  // Status only — the room code is never exposed through this.
  inGame: z.boolean(),
  lastSeenAt: z.number(),
});
type FriendPerson = z.infer<typeof friendPersonSchema>;

function makePublicId(): string {
  // Player ID সর্বোচ্চ ৫ সংখ্যার (user-এর চাওয়া)।
  return String(10000 + Math.floor(Math.random() * 90000));
}

// The public player ID is derived from the identity key, so the SAME
// player gets the SAME ID even after the server database is wiped
// (Render's free plan has no persistent disk: a restart/redeploy erases
// profiles and friendships). That stability is what lets a phone-side
// saved-friends backup re-link the same two people afterwards instead
// of the friend list coming back empty. One-way hash: knowing the ID
// reveals nothing about the identity key behind it.
function deterministicPublicId(identity: string, salt = 0): string {
  const hash = (seed: number): number => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < identity.length; i++) {
      const ch = identity.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 =
      Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
      Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 =
      Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
      Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  };
  // ৫ সংখ্যার ID (10000–99999)। Salt দিয়ে collision হলে পরের
  // deterministic প্রার্থী ID পাওয়া যায়, তবু একই player-এর একই ID থাকে।
  const n = hash(0x9e3779b9 ^ Math.imul(salt + 1, 0x85ebca6b));
  return String(10000 + (n % 90000));
}

// A saved friend whose profile does not exist yet (they have not opened
// the game since the server was wiped) gets a placeholder profile under
// this identity, so they still show in the list by name. When the real
// player returns and claims their deterministic ID, the placeholder's
// friendship/invite rows are re-pointed at the real identity.
const SAVED_PLACEHOLDER_PREFIX = "saved:";

async function mergePlaceholderInto(ctx: Ctx, placeholderKey: string, me: string) {
  const db = ctx.db<typeof schema>();
  await db
    .update(schema.friendships)
    .set({ requesterKey: me })
    .where(eq(schema.friendships.requesterKey, placeholderKey));
  await db
    .update(schema.friendships)
    .set({ addresseeKey: me })
    .where(eq(schema.friendships.addresseeKey, placeholderKey));
  await db
    .update(schema.gameInvites)
    .set({ fromKey: me })
    .where(eq(schema.gameInvites.fromKey, placeholderKey));
  await db
    .update(schema.gameInvites)
    .set({ toKey: me })
    .where(eq(schema.gameInvites.toKey, placeholderKey));
}

// Every player who opens the game (home poll, creating/joining a room)
// gets a directory profile so friends can find them by name. Also the
// presence heartbeat: lastSeenAt drives the online dot.
async function upsertProfile(
  ctx: Ctx,
  me: string,
  name: string,
  avatar: string,
  avatarKey: string | null,
): Promise<ProfileRow> {
  const db = ctx.db<typeof schema>();
  const now = new Date();
  const existing = await db
    .select()
    .from(schema.playerProfiles)
    .where(eq(schema.playerProfiles.identityKey, me))
    .limit(1);
  const prev = existing[0];
  // ৫ সংখ্যার stable ID প্রার্থী: প্রথমটা অন্য player-এর হাতে থাকলে
  // পরের salt-এরটাও deterministic, তাই wipe-এর পরেও একই ID ফিরে আসে।
  const candidates = Array.from({ length: 16 }, (_, salt) => deterministicPublicId(me, salt));
  if (prev) {
    // পুরনো বড় ID (P + ৯ অক্ষর) ৫ সংখ্যার stable ID-তে migrate হবে;
    // ইতিমধ্যে ৫ সংখ্যার হলে সেটাই থাকবে। Placeholder ধরে রাখলে absorb।
    let publicId = prev.publicId;
    if (!/^\d{5}$/.test(publicId)) {
      for (const candidate of candidates) {
        const holder = await db
          .select()
          .from(schema.playerProfiles)
          .where(eq(schema.playerProfiles.publicId, candidate))
          .limit(1);
        const held = holder[0];
        if (!held) { publicId = candidate; break; }
        if (held.identityKey === `${SAVED_PLACEHOLDER_PREFIX}${candidate}`) {
          await mergePlaceholderInto(ctx, held.identityKey, me);
          await db
            .delete(schema.playerProfiles)
            .where(eq(schema.playerProfiles.identityKey, held.identityKey));
          publicId = candidate;
          break;
        }
        // অন্য আসল player ধরে আছে — পরের প্রার্থী দেখো।
      }
      for (let i = 0; i < 8 && !/^\d{5}$/.test(publicId); i++) {
        const candidate = makePublicId();
        const holder = await db
          .select()
          .from(schema.playerProfiles)
          .where(eq(schema.playerProfiles.publicId, candidate))
          .limit(1);
        if (!holder[0]) publicId = candidate;
      }
    }
    const updated = await db
      .update(schema.playerProfiles)
      // A null key means "this device does not carry the photo", not
      // "delete it" — deleting goes through clearAvatar. Wiping here made
      // the photo vanish from friend lists whenever another device (or a
      // cleared browser) opened the game.
      .set({
        name,
        avatar,
        avatarKey: avatarKey ?? prev.avatarKey,
        publicId,
        lastSeenAt: now,
        updatedAt: now,
      })
      .where(eq(schema.playerProfiles.identityKey, me))
      .returning();
    return updated[0] ?? prev;
  }
  // No profile yet. A friend may already have restored us as a
  // placeholder under one of our stable ID candidates — claim it so
  // the saved friendship rows point at the real identity again.
  for (const candidate of candidates) {
    const holder = await db
      .select()
      .from(schema.playerProfiles)
      .where(eq(schema.playerProfiles.publicId, candidate))
      .limit(1);
    const held = holder[0];
    if (held && held.identityKey === `${SAVED_PLACEHOLDER_PREFIX}${candidate}`) {
      await mergePlaceholderInto(ctx, held.identityKey, me);
      const claimed = await db
        .update(schema.playerProfiles)
        .set({
          identityKey: me,
          name,
          avatar,
          avatarKey: avatarKey ?? held.avatarKey,
          // The real player's first return starts now, whatever date the
          // placeholder was created on.
          createdAt: now,
          lastSeenAt: now,
          updatedAt: now,
        })
        .where(eq(schema.playerProfiles.identityKey, held.identityKey))
        .returning();
      if (claimed[0]) return claimed[0];
    }
    if (held) continue; // অন্য player-এর ID — পরের প্রার্থী
    const inserted = await db
      .insert(schema.playerProfiles)
      .values({
        identityKey: me,
        publicId: candidate,
        name,
        avatar,
        avatarKey,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted[0]) return inserted[0];
    // Lost a race with ourselves (same identity) — read the winner back.
    const again = await db
      .select()
      .from(schema.playerProfiles)
      .where(eq(schema.playerProfiles.identityKey, me))
      .limit(1);
    if (again[0]) return again[0];
  }
  throw new Error("প্রোফাইল তৈরি করা গেল না, আবার চেষ্টা করো");
}

async function profileByPublicId(ctx: Ctx, publicId: string): Promise<ProfileRow> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.playerProfiles)
    .where(eq(schema.playerProfiles.publicId, publicId))
    .limit(1);
  const row = rows[0];
  if (!row) throw new Error("এই খেলোয়াড়কে পাওয়া গেল না");
  return row;
}

// Relation of each key to `me`, in one query over my friendship rows.
async function relationsFor(
  ctx: Ctx,
  me: string,
  keys: string[],
): Promise<Map<string, Relation>> {
  const map = new Map<string, Relation>();
  const others = keys.filter((k) => k !== me);
  if (others.length === 0) return map;
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.friendships)
    .where(
      or(
        and(
          eq(schema.friendships.requesterKey, me),
          inArray(schema.friendships.addresseeKey, others),
        ),
        and(
          eq(schema.friendships.addresseeKey, me),
          inArray(schema.friendships.requesterKey, others),
        ),
      ),
    );
  for (const r of rows) {
    const other = r.requesterKey === me ? r.addresseeKey : r.requesterKey;
    map.set(
      other,
      r.status === "accepted"
        ? "friend"
        : r.requesterKey === me
          ? "pending_out"
          : "pending_in",
    );
  }
  return map;
}

async function friendPeople(
  ctx: Ctx,
  profiles: ProfileRow[],
): Promise<FriendPerson[]> {
  if (profiles.length === 0) return [];
  const db = ctx.db<typeof schema>();
  const urls = await avatarUrls(ctx, profiles.map((p) => p.avatarKey));
  const stats = await db
    .select()
    .from(schema.playerStats)
    .where(
      inArray(
        schema.playerStats.identityKey,
        profiles.map((p) => p.identityKey),
      ),
    );
  const levelByKey = new Map(
    stats.map((s) => [s.identityKey, levelInfo(s.wins, s.games, s.points).level]),
  );
  const now = Date.now();
  // Who is seated in a running game right now? Scan recently-active
  // playing rooms (a stale abandoned room must not mark someone as
  // playing forever) and match seats against these profiles only.
  // Only someone seen in the last 2 minutes can actually be playing
  // (their client heartbeats every few seconds) — when nobody qualifies,
  // skip the room scan entirely instead of parsing room states on every
  // friends poll.
  const wanted = new Set(
    profiles
      .filter((p) => now - p.lastSeenAt.getTime() < 120_000)
      .map((p) => p.identityKey),
  );
  const playingKeys = new Set<string>();
  const liveRooms =
    wanted.size === 0
      ? []
      : await db
          .select({ state: schema.rooms.state })
          .from(schema.rooms)
          .where(
            and(
              eq(schema.rooms.phase, "playing"),
              gt(schema.rooms.updatedAt, new Date(now - 30 * 60_000)),
            ),
          )
          .orderBy(desc(schema.rooms.updatedAt))
          .limit(80);
  for (const row of liveRooms) {
    try {
      const state = JSON.parse(row.state) as {
        players?: { key: string; isBot: boolean; left: boolean }[];
      };
      for (const p of state.players ?? []) {
        if (!p.isBot && !p.left && wanted.has(p.key)) playingKeys.add(p.key);
      }
    } catch {
      /* unreadable room state — skip it */
    }
    if (playingKeys.size >= wanted.size) break;
  }
  return profiles.map((p) => ({
    publicId: p.publicId,
    name: p.name,
    avatar: p.avatar,
    avatarUrl: p.avatarKey ? (urls.get(p.avatarKey) ?? null) : null,
    level: levelByKey.get(p.identityKey) ?? 1,
    online: now - p.lastSeenAt.getTime() < 45_000,
    inGame: playingKeys.has(p.identityKey),
    lastSeenAt: p.lastSeenAt.getTime(),
  }));
}

export interface SavedFriendInput {
  publicId: string;
  name: string;
  avatar: string;
}

// Re-link friends the phone remembers after the server database was
// wiped (free hosting restart). Consent is preserved: my backup alone
// only creates a pending row; it becomes an accepted friendship when
// the other side also has me saved (their restore upgrades the pending
// row), which is exactly the state both phones were in before the wipe.
// Nobody has to search by name or accept a request again — both players
// just open the game once. A friend who has not returned yet is kept as
// a placeholder profile so they still appear in the list by name.
//
// Creating brand-new pending rows is limited to a fresh profile (the
// first days after a wipe/reinstall): after that, a missing friendship
// means someone removed it, and a stale backup must not resurrect it.
// Upgrading an existing pending row (mutual backup) always applies.
const RESTORE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

async function restoreSavedFriends(
  ctx: Ctx,
  me: string,
  myProfile: ProfileRow,
  saved: SavedFriendInput[],
) {
  if (saved.length === 0) return;
  const db = ctx.db<typeof schema>();
  const now = new Date();
  const freshProfile = now.getTime() - myProfile.createdAt.getTime() < RESTORE_WINDOW_MS;
  const seen = new Set<string>();
  for (const entry of saved) {
    const publicId = entry.publicId.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,20}$/.test(publicId)) continue;
    if (publicId === myProfile.publicId || seen.has(publicId)) continue;
    seen.add(publicId);

    let profile = (
      await db
        .select()
        .from(schema.playerProfiles)
        .where(eq(schema.playerProfiles.publicId, publicId))
        .limit(1)
    )[0];
    if (!profile) {
      if (!freshProfile) continue;
      const placeholderKey = `${SAVED_PLACEHOLDER_PREFIX}${publicId}`;
      await db
        .insert(schema.playerProfiles)
        .values({
          identityKey: placeholderKey,
          publicId,
          name: entry.name.trim().slice(0, 24) || "খেলোয়াড়",
          avatar: entry.avatar.slice(0, 8) || "🦊",
          avatarKey: null,
          // Never seen on this server yet: offline until they return.
          lastSeenAt: new Date(0),
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
      profile = (
        await db
          .select()
          .from(schema.playerProfiles)
          .where(eq(schema.playerProfiles.publicId, publicId))
          .limit(1)
      )[0];
      if (!profile) continue;
    }
    const otherKey = profile.identityKey;
    if (otherKey === me) continue;

    const rows = await db
      .select()
      .from(schema.friendships)
      .where(
        or(
          and(
            eq(schema.friendships.requesterKey, me),
            eq(schema.friendships.addresseeKey, otherKey),
          ),
          and(
            eq(schema.friendships.requesterKey, otherKey),
            eq(schema.friendships.addresseeKey, me),
          ),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) {
      if (!freshProfile) continue;
      await db.insert(schema.friendships).values({
        requesterKey: me,
        addresseeKey: otherKey,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      });
    } else if (row.status === "pending" && row.addresseeKey === me) {
      // They already restored/requested me and I have them saved too:
      // mutual backup — the friendship is back, no accept tap needed.
      await db
        .update(schema.friendships)
        .set({ status: "accepted", updatedAt: now })
        .where(eq(schema.friendships.id, row.id));
    }
  }
}

// Shared by joinRoom and accepting a friend invite (which joins the
// invited room directly — the friend never types a code).
async function joinRoomInternal(
  ctx: Ctx,
  me: string,
  code: string,
  name: string,
  avatar: string,
  avatarKey: string | null | undefined,
  asGuest: boolean,
): Promise<{ code: string; room: RoomView }> {
  const { row, state } = await loadRoom(ctx, code);
  if (state.removedKeys.includes(me))
    throw new Error("হোস্ট তোমাকে এই রুম থেকে সরিয়ে দিয়েছে — এই রুমে আর ঢোকা যাবে না");
  const photoKey = await validAvatarKey(ctx, avatarKey);
  const profile = await upsertProfile(ctx, me, name, avatar, photoKey);
  // A device that does not carry the photo key locally must not wipe the
  // photo everyone else already sees.
  const effectivePhotoKey = photoKey ?? profile.avatarKey ?? null;
  const existing = state.players.find((p) => p.key === me);
  if (existing) {
    existing.name = name;
    existing.avatar = avatar;
    existing.avatarKey = effectivePhotoKey;
    existing.left = false;
  } else if (
    !asGuest &&
    state.phase !== "playing" &&
    state.players.length < state.settings.maxPlayers
  ) {
    state.spectators = state.spectators.filter((s) => s.key !== me);
    state.players.push({
      key: me,
      name,
      avatar,
      avatarKey: effectivePhotoKey,
      isBot: false,
      left: false,
      hand: [],
      score: 0,
      wins: 0,
      unoArmed: false,
      unoSettled: false,
      shareHandWithPlaced: false,
      place: null,
      roundPoints: 0,
    });
    emit(state, "join", `${name} রুমে ঢুকল`, state.players.length - 1, null);
  } else {
    const spec = state.spectators.find((s) => s.key === me);
    if (spec) {
      spec.name = name;
      spec.avatar = avatar;
      spec.avatarKey = effectivePhotoKey;
    } else {
      if (state.spectators.length >= 20)
        throw new Error("দর্শক ভরে গেছে — একটু পরে আবার চেষ্টা করো");
      state.spectators.push({ key: me, name, avatar, avatarKey: effectivePhotoKey });
    }
  }
  await saveRoom(ctx, row, state);
  return { code: row.code, room: await roomView(ctx, row, state, me) };
}

// Spam guard: one sender flooding reactions/GIFs/chat made every other
// screen rain/pop nonstop. Same-kind messages from one player need a
// small gap; normal play (quick phrases, a GIF now and then) never hits it.
async function rateLimitMessage(
  ctx: Ctx,
  roomId: number,
  senderKey: string,
  kind: string,
  gapMs: number,
) {
  const db = ctx.db<typeof schema>();
  const last = await db
    .select({ createdAt: schema.messages.createdAt })
    .from(schema.messages)
    .where(
      and(
        eq(schema.messages.roomId, roomId),
        eq(schema.messages.senderKey, senderKey),
        eq(schema.messages.kind, kind),
      ),
    )
    .orderBy(desc(schema.messages.id))
    .limit(1);
  const at = last[0]?.createdAt.getTime() ?? 0;
  if (Date.now() - at < gapMs)
    throw new Error("একটু ধীরে — পরেরটা এক সেকেন্ড পরে পাঠাও");
}

// ------------------------------------------------- username accounts
// Gmail-free save: username + password/PIN. Passwords are stored only
// as salted PBKDF2-HMAC-SHA256 hashes (WebCrypto, available in both
// the Space runtime and the standalone Node server).

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,20}$/;
const PBKDF2_ITERATIONS = 150_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function pbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(hash)}`;
}

async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = base64ToBytes(parts[2] ?? "");
    expected = base64ToBytes(parts[3] ?? "");
  } catch {
    return false;
  }
  const actual = await pbkdf2(password, salt, iterations);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++)
    diff |= (actual[i] ?? 0) ^ (expected[i] ?? 0);
  return diff === 0;
}

function checkedUsername(raw: string): { username: string; key: string } {
  const username = raw.trim();
  if (!USERNAME_RE.test(username))
    throw new Error(
      "Username ৩–২০ অক্ষরের হবে — শুধু English letter, number, _ . - চলবে (space নয়)",
    );
  return { username, key: username.toLowerCase() };
}

// ---------------------------------------------------------------- actions

export const Actions = {
  // Trophy shelf + season rank for the profile: championships won,
  // lifetime points, leaderboard position and the current season.
  getTrophyShelf: defineAction({
    description: "Returns the caller's tournament trophies, champion count and season rank.",
    request: z.object({ clientKey }),
    response: z.object({
      trophies: z.array(
        z.object({
          title: z.string(),
          code: z.string(),
          points: z.number(),
          at: z.number(),
        }),
      ),
      championCount: z.number(),
      points: z.number(),
      rank: z.number().nullable(),
      totalPlayers: z.number(),
      season: z.string(),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.tournamentTrophies)
        .where(eq(schema.tournamentTrophies.identityKey, me))
        .orderBy(desc(schema.tournamentTrophies.createdAt))
        .limit(50);
      const allStats = await db
        .select()
        .from(schema.playerStats)
        .orderBy(desc(schema.playerStats.points));
      const myIndex = allStats.findIndex((r) => r.identityKey === me);
      const nowDhaka = new Date(
        new Date().toLocaleString("en-US", { timeZone: "Asia/Dhaka" }),
      );
      const season = `${nowDhaka.getFullYear()}-${String(nowDhaka.getMonth() + 1).padStart(2, "0")}`;
      return {
        trophies: rows.map((r) => ({
          title: r.title,
          code: r.tournamentCode,
          points: r.points,
          at: r.createdAt.getTime(),
        })),
        championCount: rows.length,
        points: myIndex >= 0 ? (allStats[myIndex]?.points ?? 0) : 0,
        rank: myIndex >= 0 ? myIndex + 1 : null,
        totalPlayers: allStats.length,
        season,
      };
    },
  }),

  getMyProfile: defineAction({
    description:
      "Returns the caller's full profile for the profile page: name, photo, public ID, lifetime stats and level, leaderboard rank, tournament trophies, season, and recent daily results.",
    request: z.object({ clientKey }),
    response: z.object({
      name: z.string(),
      avatar: z.string(),
      avatarUrl: z.string().nullable(),
      publicId: z.string().nullable(),
      wins: z.number(),
      games: z.number(),
      points: z.number(),
      level: levelSchema,
      rank: z.number().nullable(),
      totalPlayers: z.number(),
      trophies: z.array(
        z.object({ title: z.string(), points: z.number(), at: z.number() }),
      ),
      championCount: z.number(),
      season: z.string(),
      recentDays: z.array(
        z.object({
          day: z.string(),
          wins: z.number(),
          games: z.number(),
          points: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const profile = (
        await db
          .select()
          .from(schema.playerProfiles)
          .where(eq(schema.playerProfiles.identityKey, me))
          .limit(1)
      )[0];
      const statsRow = (
        await db
          .select()
          .from(schema.playerStats)
          .where(eq(schema.playerStats.identityKey, me))
          .limit(1)
      )[0];
      const stats = publicStats(statsRow);
      const allStats = await db
        .select()
        .from(schema.playerStats)
        .orderBy(desc(schema.playerStats.points));
      const myIndex = allStats.findIndex((r) => r.identityKey === me);
      const trophyRows = await db
        .select()
        .from(schema.tournamentTrophies)
        .where(eq(schema.tournamentTrophies.identityKey, me))
        .orderBy(desc(schema.tournamentTrophies.createdAt))
        .limit(12);
      const daily = await db
        .select()
        .from(schema.dailyStats)
        .where(eq(schema.dailyStats.identityKey, me))
        .orderBy(desc(schema.dailyStats.day))
        .limit(10);
      const urls = await avatarUrls(ctx, [profile?.avatarKey ?? null]);
      const nowDhaka = new Date(
        new Date().toLocaleString("en-US", { timeZone: "Asia/Dhaka" }),
      );
      return {
        name: profile?.name ?? statsRow?.name ?? "",
        avatar: profile?.avatar ?? statsRow?.avatar ?? "🦊",
        avatarUrl: profile?.avatarKey
          ? (urls.get(profile.avatarKey) ?? null)
          : null,
        publicId: profile?.publicId ?? null,
        wins: stats.wins,
        games: stats.games,
        points: stats.points,
        level: stats.level,
        rank: myIndex >= 0 ? myIndex + 1 : null,
        totalPlayers: allStats.length,
        trophies: trophyRows.map((r) => ({
          title: r.title,
          points: r.points,
          at: r.createdAt.getTime(),
        })),
        championCount: trophyRows.length,
        season: `${nowDhaka.getFullYear()}-${String(nowDhaka.getMonth() + 1).padStart(2, "0")}`,
        recentDays: daily.map((d) => ({
          day: d.day,
          wins: d.wins,
          games: d.games,
          points: d.points,
        })),
      };
    },
  }),

  // Spectator mode: public rooms currently playing, watchable live.
  listWatchableRooms: defineAction({
    description: "Lists public UNO rooms currently playing that anyone can spectate.",
    request: z.object({ clientKey }),
    response: z.object({
      rooms: z.array(
        z.object({
          code: z.string(),
          hostName: z.string(),
          playerCount: z.number(),
          spectators: z.number(),
          round: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.rooms)
        .orderBy(desc(schema.rooms.updatedAt))
        .limit(80);
      const rooms = [];
      for (const row of rows) {
        if (rooms.length >= 8) break;
        let state: GameState;
        try {
          state = JSON.parse(row.state) as GameState;
        } catch {
          continue;
        }
        if (!Array.isArray(state.players) || !state.settings) continue;
        if (state.phase !== "playing" || !state.settings.isPublic) continue;
        if (state.players.some((pl) => pl.key === me)) continue;
        const host = state.players.find((pl) => pl.key === row.hostKey);
        rooms.push({
          code: row.code,
          hostName: host?.name ?? "—",
          playerCount: state.players.length,
          spectators: Array.isArray(state.spectators) ? state.spectators.length : 0,
          round: typeof state.round === "number" ? state.round : 1,
        });
      }
      return { rooms };
    },
  }),

  listLobby: defineAction({
    description: "Lists public UNO rooms, the caller's own rooms, and the leaderboard.",
    request: z.object({ clientKey }),
    response: z.object({
      rooms: z.array(
        z.object({
          code: z.string(),
          hostName: z.string(),
          playerCount: z.number(),
          maxPlayers: z.number(),
          phase: z.string(),
          isPublic: z.boolean(),
          cardsPerPlayer: z.number(),
          mine: z.boolean(),
          updatedAt: z.number(),
        }),
      ),
      leaderboard: z.array(
        z.object({
          name: z.string(),
          avatar: z.string(),
          avatarUrl: z.string().nullable(),
          wins: z.number(),
          games: z.number(),
          points: z.number(),
          level: z.number(),
          publicId: z.string().nullable(),
          relation: z.enum(["me", "friend", "pending_out", "pending_in", "none"]),
        }),
      ),
      me: z.object({
        wins: z.number(),
        games: z.number(),
        abandoned: z.number(),
        points: z.number(),
        level: levelSchema,
        rank: z.number().nullable(),
      }),
      // Today's leaderboard (Asia/Dhaka day): only rounds finished today.
      dailyLeaderboard: z.array(
        z.object({
          name: z.string(),
          avatar: z.string(),
          avatarUrl: z.string().nullable(),
          wins: z.number(),
          games: z.number(),
          points: z.number(),
          publicId: z.string().nullable(),
          relation: z.enum(["me", "friend", "pending_out", "pending_in", "none"]),
        }),
      ),
      dailyMe: z.object({
        wins: z.number(),
        games: z.number(),
        points: z.number(),
        rank: z.number().nullable(),
      }),
      tournaments: z.array(
        z.object({
          code: z.string(),
          name: z.string(),
          size: z.number(),
          phase: z.string(),
          entrantCount: z.number(),
          mine: z.boolean(),
          championName: z.string().nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.rooms)
        .orderBy(desc(schema.rooms.updatedAt))
        .limit(80);
      const rooms = [];
      let mineCount = 0;
      let publicCount = 0;
      for (const row of rows) {
        let state: GameState;
        try {
          state = JSON.parse(row.state) as GameState;
        } catch {
          continue;
        }
        // One legacy/corrupt room row must never take the whole lobby
        // down (it did: missing players/settings threw here and the home
        // screen lost rooms, leaderboard and profile together).
        if (!Array.isArray(state.players) || !state.settings) continue;
        const maxPlayers = typeof state.settings.maxPlayers === "number" ? state.settings.maxPlayers : 4;
        const mine = state.players.some((p) => p.key === me) || row.hostKey === me;
        const joinable = state.phase !== "playing" && state.players.length < maxPlayers;
        if (!mine && !(state.settings.isPublic && joinable)) continue;
        // Own rooms and public rooms get separate candidate quotas:
        // stale rooms of mine used to fill the whole list and hide
        // every public room other players had opened.
        if (mine && mineCount >= 2) continue;
        if (!mine && publicCount >= 2) continue;
        if (mine) mineCount += 1;
        else publicCount += 1;
        const host = state.players.find((p) => p.key === row.hostKey);
        rooms.push({
          code: row.code,
          hostName: host?.name ?? "—",
          playerCount: state.players.length,
          maxPlayers,
          phase: state.phase ?? "lobby",
          isPublic: !!state.settings.isPublic,
          cardsPerPlayer: typeof state.settings.cardsPerPlayer === "number" ? state.settings.cardsPerPlayer : 8,
          mine,
          updatedAt: row.updatedAt.getTime(),
        });
        if (mineCount >= 2 && publicCount >= 2) break;
      }
      // Home shows at most 2 rooms — a longer list just clutters it.
      // Keep the newest room of mine and the newest public room so
      // neither kind hides the other, then fill any spare slot by
      // recency and display newest first.
      const picked: typeof rooms = [];
      for (const r of [rooms.find((x) => x.mine), rooms.find((x) => !x.mine)]) {
        if (r && !picked.includes(r)) picked.push(r);
      }
      for (const r of rooms) {
        if (picked.length >= 2) break;
        if (!picked.includes(r)) picked.push(r);
      }
      picked.sort((a, b) => b.updatedAt - a.updatedAt);
      rooms.splice(0, rooms.length, ...picked);
      const stats = await db
        .select()
        .from(schema.playerStats)
        .orderBy(desc(schema.playerStats.wins), desc(schema.playerStats.points))
        .limit(15);
      const dailyRows = await db
        .select()
        .from(schema.dailyStats)
        .where(eq(schema.dailyStats.day, dhakaDay()))
        .orderBy(desc(schema.dailyStats.wins), desc(schema.dailyStats.points))
        .limit(15);
      const myDaily = dailyRows.find((r) => r.identityKey === me) ??
        (
          await db
            .select()
            .from(schema.dailyStats)
            .where(
              and(
                eq(schema.dailyStats.identityKey, me),
                eq(schema.dailyStats.day, dhakaDay()),
              ),
            )
            .limit(1)
        )[0];
      // Rank by COUNT query: loading every stats row on each home poll
      // grew with the player base and lagged the free server.
      const myDailyRank = myDaily
        ? ((
            await db
              .select({ n: count() })
              .from(schema.dailyStats)
              .where(
                and(
                  eq(schema.dailyStats.day, dhakaDay()),
                  or(
                    gt(schema.dailyStats.wins, myDaily.wins),
                    and(
                      eq(schema.dailyStats.wins, myDaily.wins),
                      gt(schema.dailyStats.points, myDaily.points),
                    ),
                  ),
                ),
              )
          )[0]?.n ?? 0) + 1
        : null;
      const urls = await avatarUrls(ctx, [
        ...stats.map((s) => s.avatarKey),
        ...dailyRows.map((s) => s.avatarKey),
      ]);
      const myStatRows = await db
        .select()
        .from(schema.playerStats)
        .where(eq(schema.playerStats.identityKey, me))
        .limit(1);
      const myStats = myStatRows[0];
      const myRank = myStats
        ? ((
            await db
              .select({ n: count() })
              .from(schema.playerStats)
              .where(
                or(
                  gt(schema.playerStats.wins, myStats.wins),
                  and(
                    eq(schema.playerStats.wins, myStats.wins),
                    gt(schema.playerStats.points, myStats.points),
                  ),
                ),
              )
          )[0]?.n ?? 0) + 1
        : null;
      const tRows = await db
        .select()
        .from(schema.tournaments)
        .orderBy(desc(schema.tournaments.updatedAt))
        .limit(20);
      const tournaments = [];
      for (const t of tRows) {
        let ts: TournamentState;
        try {
          ts = JSON.parse(t.state) as TournamentState;
        } catch {
          continue;
        }
        if (!Array.isArray(ts.entrants)) continue;
        const mine = ts.entrants.some((e) => e.key === me) || t.hostKey === me;
        if (!mine && ts.phase !== "open") continue;
        tournaments.push({
          code: t.code,
          name: ts.name ?? "টুর্নামেন্ট",
          size: typeof ts.size === "number" ? ts.size : 4,
          phase: ts.phase ?? "open",
          entrantCount: ts.entrants.length,
          mine,
          championName:
            ts.champion !== null && ts.champion !== undefined
              ? (ts.entrants[ts.champion]?.name ?? null)
              : null,
        });
        if (tournaments.length >= 10) break;
      }
      const lbKeys = [
        ...new Set([
          ...stats.map((s) => s.identityKey),
          ...dailyRows.map((s) => s.identityKey),
        ]),
      ];
      const lbProfiles = lbKeys.length
        ? await db
            .select()
            .from(schema.playerProfiles)
            .where(inArray(schema.playerProfiles.identityKey, lbKeys))
        : [];
      const lbPublicId = new Map(lbProfiles.map((p) => [p.identityKey, p.publicId]));
      const lbRelations = await relationsFor(ctx, me, lbKeys);
      return {
        rooms,
        leaderboard: stats.map((s) => ({
          name: s.name,
          avatar: s.avatar,
          avatarUrl: s.avatarKey ? (urls.get(s.avatarKey) ?? null) : null,
          wins: s.wins,
          games: s.games,
          points: s.points,
          level: levelInfo(s.wins, s.games, s.points).level,
          publicId: lbPublicId.get(s.identityKey) ?? null,
          relation:
            s.identityKey === me
              ? ("me" as const)
              : (lbRelations.get(s.identityKey) ?? ("none" as const)),
        })),
        dailyLeaderboard: dailyRows.map((s) => ({
          name: s.name,
          avatar: s.avatar,
          avatarUrl: s.avatarKey ? (urls.get(s.avatarKey) ?? null) : null,
          wins: s.wins,
          games: s.games,
          points: s.points,
          publicId: lbPublicId.get(s.identityKey) ?? null,
          relation:
            s.identityKey === me
              ? ("me" as const)
              : (lbRelations.get(s.identityKey) ?? ("none" as const)),
        })),
        dailyMe: {
          wins: myDaily?.wins ?? 0,
          games: myDaily?.games ?? 0,
          points: myDaily?.points ?? 0,
          rank: myDailyRank,
        },
        me: {
          wins: myStats?.wins ?? 0,
          games: myStats?.games ?? 0,
          abandoned: myStats?.abandoned ?? 0,
          points: myStats?.points ?? 0,
          level: levelInfo(myStats?.wins ?? 0, myStats?.games ?? 0, myStats?.points ?? 0),
          rank: myRank,
        },
        tournaments,
      };
    },
  }),

  createRoom: defineAction({
    description: "Creates a UNO room with the chosen settings, optionally adding bots and starting immediately.",
    request: z.object({
      clientKey,
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput,
      settings: settingsInput,
      bots: z.number().int().min(0).max(3).default(0),
      autoStart: z.boolean().default(false),
    }),
    response: z.object({ code: z.string(), room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      // Clean up week-old rooms.
      const cutoff = new Date(Date.now() - 7 * 24 * 3600 * 1000);
      const stale = await db
        .select({ id: schema.rooms.id, code: schema.rooms.code })
        .from(schema.rooms)
        .where(lt(schema.rooms.updatedAt, cutoff));
      for (const s of stale) {
        await db.delete(schema.messages).where(eq(schema.messages.roomId, s.id));
        await db
          .delete(schema.voiceSignals)
          .where(eq(schema.voiceSignals.roomCode, s.code));
        await db.delete(schema.rooms).where(eq(schema.rooms.id, s.id));
      }
      await db
        .delete(schema.tournaments)
        .where(lt(schema.tournaments.updatedAt, cutoff));

      const photoKey = await validAvatarKey(ctx, args.avatarKey);
      const profile = await upsertProfile(ctx, me, args.name, args.avatar, photoKey);
      const state = newState(args.settings);
      state.players.push({
        key: me,
        name: args.name,
        avatar: args.avatar,
        avatarKey: photoKey ?? profile.avatarKey ?? null,
        isBot: false,
        left: false,
        hand: [],
        score: 0,
        wins: 0,
        unoArmed: false,
        unoSettled: false,
        shareHandWithPlaced: false,
      place: null,
      roundPoints: 0,
      });
      const botCount = Math.min(args.bots, args.settings.maxPlayers - 1);
      for (let i = 0; i < botCount; i++) addBot(state);
      if (args.autoStart && state.players.length >= 2) startRound(state);

      let row: RoomRow | undefined;
      for (let attempt = 0; attempt < 8 && !row; attempt++) {
        const inserted = await db
          .insert(schema.rooms)
          .values({
            code: makeCode(),
            hostKey: me,
            phase: state.phase,
            isPublic: args.settings.isPublic ? 1 : 0,
            state: JSON.stringify(state),
          })
          .onConflictDoNothing()
          .returning();
        row = inserted[0];
      }
      if (!row) throw new Error("রুম তৈরি করা গেল না, আবার চেষ্টা করো");
      await saveRoom(ctx, row, state);
      return { code: row.code, room: await roomView(ctx, row, state, me) };
    },
  }),

  joinRoom: defineAction({
    description: "Joins a UNO room by code as a player if a seat is free, otherwise as a spectator; asGuest joins explicitly as a guest spectator without taking a seat. Reconnects existing players.",
    request: z.object({
      clientKey,
      code: codeInput,
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput,
      asGuest: z.boolean().default(false),
    }),
    response: z.object({ code: z.string(), room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      return joinRoomInternal(
        ctx,
        me,
        args.code,
        args.name,
        args.avatar,
        args.avatarKey,
        args.asGuest,
      );
    },
  }),

  getRoom: defineAction({
    description: "Returns the sanitized room view: the caller's own hand and public table state.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ room: roomViewSchema.nullable() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      try {
        const loaded = await loadRoom(ctx, args.code);
        // Opening the room screen seats a tournament player at the table;
        // when the second player arrives the turn timer starts. This is
        // the only write getRoom ever makes, and only on first entry.
        if (markTournamentEntered(loaded.state, me)) {
          try {
            await saveRoom(ctx, loaded.row, loaded.state);
          } catch {
            const fresh = await loadRoom(ctx, args.code);
            return { room: await roomView(ctx, fresh.row, fresh.state, me) };
          }
        }
        // An expired turn timer resolves on any poll, not only when the
        // watching client's timeout driver fires — a throttled background
        // tab must not freeze the table at 0s. Bot seats keep their paced
        // client/background driver so their moves stay watchable.
        const turnPlayer = loaded.state.players[loaded.state.turn];
        if (
          loaded.state.phase === "playing" &&
          loaded.state.turnDeadline !== null &&
          Date.now() > loaded.state.turnDeadline &&
          turnPlayer &&
          !botControlled(loaded.state, turnPlayer)
        ) {
          applyTimeout(loaded.state);
          try {
            await saveRoom(ctx, loaded.row, loaded.state);
          } catch {
            const fresh = await loadRoom(ctx, args.code);
            return { room: await roomView(ctx, fresh.row, fresh.state, me) };
          }
        }
        return { room: await roomView(ctx, loaded.row, loaded.state, me) };
      } catch (e) {
        // Only a genuinely missing room is "room is gone"; a server/DB
        // failure must surface as an error so the client offers retry
        // instead of telling the player their room vanished.
        if (e instanceof Error && e.message.startsWith("রুম পাওয়া যায়নি"))
          return { room: null };
        throw e;
      }
    },
  }),

  updateSettings: defineAction({
    description: "Host updates room settings while in the lobby.",
    request: z.object({ clientKey, code: codeInput, settings: settingsInput }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      requireHost(row, me);
      if (state.tournament) throw new Error("টুর্নামেন্ট ম্যাচের সেটিং বদলানো যাবে না");
      if (state.phase === "playing") throw new Error("খেলা চলাকালীন সেটিং বদলানো যাবে না");
      if (args.settings.maxPlayers < state.players.length)
        throw new Error("খেলোয়াড় সংখ্যার চেয়ে কম সিট রাখা যাবে না");
      state.settings = args.settings;
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  // No addBot action: friend rooms are human-only. Bots only enter through
  // createRoom's bots option (quick play vs bots) and tournament matches.

  removePlayer: defineAction({
    description: "Host removes a player from a seat; mid-game in a friend room the seat is skipped (no bot), in a bot room a bot takes over.",
    request: z.object({ clientKey, code: codeInput, seat: z.number().int().min(0).max(3) }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      requireHost(row, me);
      // Removing the opponent from a tournament match would hand the host
      // a forfeit win — never allowed there.
      if (state.tournament) throw new Error("টুর্নামেন্ট ম্যাচে খেলোয়াড় সরানো যাবে না");
      const target = state.players[args.seat];
      if (!target) throw new Error("এই সিটে কেউ নেই");
      if (target.key === me) throw new Error("নিজেকে সরানো যাবে না");
      if (!target.isBot && !state.removedKeys.includes(target.key))
        state.removedKeys.push(target.key);
      if (state.phase === "playing") {
        target.left = true;
        emit(
          state,
          "removed",
          humanOnlyRoom(state)
            ? `${target.name}-কে মাঝপথে সরিয়ে দেওয়া হলো (abandoned হিসেবে রেকর্ড হলো)`
            : `${target.name}-কে মাঝপথে সরিয়ে দেওয়া হলো — সিট বট চালাবে (abandoned হিসেবে রেকর্ড হলো)`,
          args.seat,
          null,
        );
        settleLeftSeats(state);
      } else {
        splicePlayer(state, args.seat);
        emit(state, "leave", `${target.name} সরিয়ে দেওয়া হলো`, args.seat, null);
      }
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  startGame: defineAction({
    description: "Host starts a round; needs 2 to 4 players.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      requireHost(row, me);
      if (state.tournament)
        throw new Error("টুর্নামেন্ট ম্যাচ নিজে নিজেই শুরু হয় — টুর্নামেন্ট পেজে ফিরে যাও");
      if (state.phase === "playing") throw new Error("খেলা ইতিমধ্যে চলছে");
      if (state.players.filter((p) => p.isBot || !p.left).length < 2)
        throw new Error("কমপক্ষে ২ জন লাগবে — কোড দিয়ে বন্ধু ডাকো");
      startRound(state);
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  voteRematch: defineAction({
    description:
      "Votes for (or withdraws a vote for) a rematch after a finished round. When a majority of the human players still at the table have voted, the next round starts immediately for everyone.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      if (state.tournament)
        throw new Error("টুর্নামেন্ট ম্যাচে rematch ভোট নেই — টুর্নামেন্ট পেজে ফিরে যাও");
      if (state.phase !== "finished")
        throw new Error("রাউন্ড শেষ হলেই rematch ভোট দেওয়া যাবে");
      const seat = state.players.findIndex((pl) => pl.key === me);
      const player = seat >= 0 ? state.players[seat] : undefined;
      if (!player || player.isBot)
        throw new Error("শুধু এই রুমের খেলোয়াড়রাই rematch ভোট দিতে পারবে");
      if (player.left)
        throw new Error("তুমি রুম ছেড়ে গিয়েছিলে — আগে আবার খেলায় ফিরো");
      state.rematchVotes = Array.isArray(state.rematchVotes)
        ? state.rematchVotes
        : [];
      if (state.rematchVotes.includes(seat)) {
        state.rematchVotes = state.rematchVotes.filter((v) => v !== seat);
      } else {
        state.rematchVotes.push(seat);
        const info = rematchInfo(state, me);
        if (info.votes.length >= info.needed) {
          if (state.players.filter((pl) => pl.isBot || !pl.left).length < 2)
            throw new Error("কমপক্ষে ২ জন লাগবে — কোড দিয়ে বন্ধু ডাকো");
          emit(
            state,
            "rematch",
            `Rematch ভোট পাস (${info.votes.length}/${info.humanCount}) — আবার খেলা শুরু!`,
            seat,
            null,
          );
          startRound(state);
        }
      }
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  setShareHand: defineAction({
    description:
      "Grants or revokes the caller's permission for already-placed (finished, watch-only) players to see the caller's hand face-up while the caller keeps playing for the next place. Only the player themselves can change it; spectators never see the hand.",
    request: z.object({ clientKey, code: codeInput, share: z.boolean() }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const player = state.players.find((pl) => pl.key === me);
      if (!player || player.isBot)
        throw new Error("শুধু এই রুমের খেলোয়াড়ই নিজের কার্ড দেখার অনুমতি বদলাতে পারবে");
      player.shareHandWithPlaced = args.share;
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  playCard: defineAction({
    description:
      "Plays a card from the caller's hand, with a chosen color for wild cards. UNO only counts via the callUno button press — playing from 2 cards to 1 without it draws the penalty. With the unoPenaltyOnce rule on that applies only the first time each round (later times need no call); with it off, every 2-to-1 play needs the call.",
    request: z.object({
      clientKey,
      code: codeInput,
      cardId: z.string().min(1).max(40),
      chosenColor: z.enum(["R", "Y", "G", "B"]).nullable().default(null),
      uno: z.boolean().default(false),
    }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      if (state.phase !== "playing") throw new Error("খেলা চলছে না");
      const seat = state.players.findIndex((p) => p.key === me);
      if (seat < 0) throw new Error("তুমি এই রুমের খেলোয়াড় না");
      const player = state.players[seat] as Player;
      if (player.left)
        throw new Error("তুমি খেলা ছেড়ে গিয়েছিলে — আগে আবার খেলায় ফিরো");
      const card = player.hand.find((c) => c.id === args.cardId);
      if (!card) throw new Error("এই কার্ড তোমার হাতে নেই");
      if (seat !== state.turn) throw new Error("এখন তোমার চাল না — শুধু যার পালা সেই খেলবে");
      if (!canPlay(state, card, player.hand)) {
        if (state.pendingDraw > 0 && state.pendingKind === "D" && card.v === "W4")
          throw new Error("Wild +4 দিয়ে +2 ঠেকানো যাবে না! শুধু +2 কার্ড দাও, না থাকলে কার্ড তোলো");
        if (state.pendingDraw > 0 && state.pendingKind === "W4" && card.v === "D")
          throw new Error("+2 দিয়ে Wild +4 ঠেকানো যাবে না! শুধু +4 কার্ড দাও, না থাকলে কার্ড তোলো");
        throw new Error("এই কার্ড এখন খেলা যাবে না");
      }
      if (card.c === "W" && !args.chosenColor) throw new Error("রং বেছে নাও");
      // args.uno is ignored on purpose: the only way to call UNO is
      // pressing the UNO button (callUno arms unoArmed). No reminder is
      // shown at 2 cards, so forgetting and playing is a real mistake
      // that draws the penalty back to 3 cards — with the unoPenaltyOnce
      // rule on, only the first time each round; off, every time (see
      // unoSettled in applyPlay).
      applyPlay(state, seat, card, args.chosenColor, false);
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  drawCard: defineAction({
    description: "Draws a card, or accepts a pending +2/+4 penalty.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const seat = requireTurn(state, me);
      if (state.hasDrawn && state.pendingDraw === 0)
        throw new Error("কার্ড তুলেছ — খেলো অথবা পাস দাও");
      if (state.settings.forcePlay && state.pendingDraw === 0) {
        const player = state.players[seat];
        if (player && player.hand.some((c) => canPlay(state, c, player.hand)))
          throw new Error("মিল কার্ড হাতে আছে — এই নিয়মে কার্ড ফেলতেই হবে, তোলা যাবে না");
      }
      applyDraw(state, seat);
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  passTurn: defineAction({
    description: "Passes after drawing a card.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const seat = requireTurn(state, me);
      if (!state.hasDrawn) throw new Error("আগে কার্ড তোলো");
      if (state.settings.forcePlay) {
        const player = state.players[seat];
        const drawn = player?.hand.find((c) => c.id === state.drawnCardId);
        if (player && drawn && canPlay(state, drawn, player.hand))
          throw new Error("তোলা কার্ডটা মিলেছে — এই নিয়মে ফেলতেই হবে, পাস দেওয়া যাবে না");
      }
      applyPass(state, seat);
      await saveRoom(ctx, row, state);
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  callUno: defineAction({
    description:
      "Presses the UNO button at exactly 2 cards; without it, playing down to 1 card draws a penalty back to 3 cards. With the unoPenaltyOnce rule on that applies only the first time each round; with it off, the call is needed every time.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const seat = state.players.findIndex((p) => p.key === me);
      const player = seat >= 0 ? state.players[seat] : undefined;
      if (!player) throw new Error("তুমি এই রুমের খেলোয়াড় না");
      if (state.phase !== "playing") throw new Error("খেলা চলছে না");
      if (player.left)
        throw new Error("তুমি খেলা ছেড়ে গিয়েছিলে — আগে আবার খেলায় ফিরো");
      if (player.hand.length !== 2)
        throw new Error(`UNO বাটন শুধু ২ কার্ড বাকি থাকলে চাপা যায় — তোমার হাতে এখন ${player.hand.length} কার্ড`);
      // Once-only rule on and already settled this round: no call needed
      // again, so a stray press announces nothing.
      if (player.unoSettled && state.settings.unoPenaltyOnce) {
        return { room: await roomView(ctx, row, state, me) };
      }
      if (!player.unoArmed) {
        player.unoArmed = true;
        emit(state, "uno-call", `${player.name}: UNO! (২ কার্ড বাকি)`, seat, null);
        await saveRoom(ctx, row, state);
      }
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  advanceBot: defineAction({
    description: "Advances one bot turn, or skips a departed seat in a friend room; guarded by event sequence so duplicate drivers are harmless.",
    request: z.object({ clientKey, code: codeInput, eventSeq: z.number().int().min(0) }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const current = state.players[state.turn];
      if (
        state.phase === "playing" &&
        current &&
        (botControlled(state, current) || current.left) &&
        state.eventSeq === args.eventSeq
      ) {
        if (botControlled(state, current)) botMove(state);
        else settleLeftSeats(state);
        await saveRoom(ctx, row, state);
      }
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  timeoutTurn: defineAction({
    description: "Resolves an expired turn timer by drawing and passing for the idle player.",
    request: z.object({ clientKey, code: codeInput, eventSeq: z.number().int().min(0) }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      if (
        state.phase === "playing" &&
        state.turnDeadline !== null &&
        Date.now() > state.turnDeadline &&
        state.eventSeq === args.eventSeq
      ) {
        applyTimeout(state);
        await saveRoom(ctx, row, state);
      }
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  sendChat: defineAction({
    description: "Sends a chat message to the room.",
    request: z.object({ clientKey, code: codeInput, text: z.string().trim().min(1).max(300) }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const sender =
        state.players.find((p) => p.key === me) ?? state.spectators.find((s) => s.key === me);
      if (!sender) throw new Error("আগে রুমে যোগ দাও");
      await rateLimitMessage(ctx, row.id, me, "chat", 400);
      const db = ctx.db<typeof schema>();
      await db.insert(schema.messages).values({
        roomId: row.id,
        senderKey: me,
        name: sender.name,
        avatar: sender.avatar,
        avatarKey: sender.avatarKey ?? null,
        text: args.text,
        kind: "chat",
      });
      ctx.invalidateQueries();
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  sendReaction: defineAction({
    description:
      "Sends a floating emoji reaction to the room; spectators also have their own extra emoji set (popcorn, peeking, gasping and friends).",
    request: z.object({ clientKey, code: codeInput, emoji: z.enum(ALL_REACTIONS as [string, ...string[]]) }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const sender =
        state.players.find((p) => p.key === me) ?? state.spectators.find((s) => s.key === me);
      if (!sender) throw new Error("আগে রুমে যোগ দাও");
      await rateLimitMessage(ctx, row.id, me, "reaction", 900);
      const db = ctx.db<typeof schema>();
      await db.insert(schema.messages).values({
        roomId: row.id,
        senderKey: me,
        name: sender.name,
        avatar: sender.avatar,
        avatarKey: sender.avatarKey ?? null,
        text: args.emoji,
        kind: "reaction",
      });
      ctx.invalidateQueries();
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  sendGif: defineAction({
    description: "Sends one of the built-in animated GIF stickers to the room chat.",
    request: z.object({ clientKey, code: codeInput, gifId: z.enum(GIF_IDS) }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const sender =
        state.players.find((p) => p.key === me) ?? state.spectators.find((s) => s.key === me);
      if (!sender) throw new Error("আগে রুমে যোগ দাও");
      await rateLimitMessage(ctx, row.id, me, "gif", 1200);
      const db = ctx.db<typeof schema>();
      await db.insert(schema.messages).values({
        roomId: row.id,
        senderKey: me,
        name: sender.name,
        avatar: sender.avatar,
        avatarKey: sender.avatarKey ?? null,
        text: args.gifId,
        kind: "gif",
      });
      ctx.invalidateQueries();
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  sendVoice: defineAction({
    description:
      "Sends a recorded voice message (max ~60 seconds) to the room chat, optionally with a voice effect (chipmunk, deep, robot or echo) that listeners hear at playback; the audio is stored as a blob and played back from the chat bubble or the gameplay-screen pop-up.",
    request: z.object({
      clientKey,
      code: codeInput,
      dataBase64: z.string().min(100).max(2_400_000),
      mimeType: z.enum(["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg"]),
      durationSec: z.number().min(0).max(65),
      effect: z.enum(VOICE_EFFECTS).optional(),
    }),
    response: z.object({ room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const sender =
        state.players.find((p) => p.key === me) ?? state.spectators.find((s) => s.key === me);
      if (!sender) throw new Error("আগে রুমে যোগ দাও");
      // Voice blobs are the biggest uploads in the game; a small gap
      // stops one sender flooding the room (and the disk) with them.
      await rateLimitMessage(ctx, row.id, me, "voice", 1500);
      let bytes: Uint8Array;
      try {
        const binary = atob(args.dataBase64);
        bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      } catch {
        throw new Error("ভয়েসটা পড়া গেল না — আবার রেকর্ড করো");
      }
      if (bytes.length < 100 || bytes.length > 1_800_000)
        throw new Error("ভয়েস মেসেজটা বেশি বড় — ছোট করে রেকর্ড করো");
      // The claimed mime type must match the actual file signature.
      const isWebm =
        bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
      const isOgg =
        bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
      const isMp4 =
        bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
      const isMp3 =
        (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
        (bytes[0] === 0xff && (bytes[1] ?? 0) >= 0xe0);
      const signatureOk =
        args.mimeType === "audio/webm"
          ? isWebm
          : args.mimeType === "audio/ogg"
            ? isOgg
            : args.mimeType === "audio/mp4"
              ? isMp4
              : isMp3;
      if (!signatureOk) throw new Error("এটা আসল ভয়েস রেকর্ডিং মনে হচ্ছে না — আবার রেকর্ড করো");
      const ext =
        args.mimeType === "audio/mp4"
          ? "m4a"
          : args.mimeType === "audio/ogg"
            ? "ogg"
            : args.mimeType === "audio/mpeg"
              ? "mp3"
              : "webm";
      const key = `voice/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const db = ctx.db<typeof schema>();
      await db.insert(schema.messages).values({
        roomId: row.id,
        senderKey: me,
        name: sender.name,
        avatar: sender.avatar,
        avatarKey: sender.avatarKey ?? null,
        text: JSON.stringify({
          k: key,
          d: Math.round(args.durationSec * 10) / 10,
          e: args.effect ?? "normal",
        }),
        kind: "voice",
      });
      ctx.invalidateQueries();
      return { room: await roomView(ctx, row, state, me) };
    },
  }),

  uploadAvatar: defineAction({
    description:
      "Uploads the player's real photo as their avatar (stored in blobs); with a room code it updates the player in that room immediately and posts a server message.",
    request: z.object({
      clientKey,
      code: codeInput.optional(),
      dataBase64: z.string().min(100).max(2_000_000),
      mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    }),
    response: z.object({
      avatarKey: z.string(),
      avatarUrl: z.string(),
      room: roomViewSchema.nullable(),
    }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      let bytes: Uint8Array;
      try {
        const binary = atob(args.dataBase64);
        bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      } catch {
        throw new Error("ছবিটা পড়া গেল না — অন্য ছবি দিয়ে চেষ্টা করো");
      }
      if (bytes.length < 100 || bytes.length > 1_500_000)
        throw new Error("ছবিটা বেশি বড় — ছোট ছবি দাও");
      // The claimed mime type must match the actual file signature.
      const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const isPng =
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      const isWebp =
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
      const signatureOk =
        args.mimeType === "image/jpeg" ? isJpeg : args.mimeType === "image/png" ? isPng : isWebp;
      if (!signatureOk) throw new Error("এটা আসল ছবি মনে হচ্ছে না — অন্য ছবি দাও");
      const ext = args.mimeType === "image/png" ? "png" : args.mimeType === "image/webp" ? "webp" : "jpg";
      const key = `avatars/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const avatarUrl = await ctx.blobs.getUrl(key);
      // Keep the friend-directory photo in step right away. Upsert, not
      // update: if no profile row exists yet (photo set before the home
      // poll ever registered one), an update matched nothing and the
      // photo lived only in that device's local storage — gone on the
      // next open. Placeholder name/avatar are overwritten by the next
      // getFriends heartbeat; best-effort so a publicId placeholder
      // conflict can never fail the upload itself.
      const db0 = ctx.db<typeof schema>();
      try {
        await db0
          .insert(schema.playerProfiles)
          .values({
            identityKey: me,
            publicId: deterministicPublicId(me),
            name: "খেলোয়াড়",
            avatar: "🦊",
            avatarKey: key,
          })
          .onConflictDoUpdate({
            target: schema.playerProfiles.identityKey,
            set: { avatarKey: key, updatedAt: new Date() },
          });
      } catch {
        await db0
          .update(schema.playerProfiles)
          .set({ avatarKey: key, updatedAt: new Date() })
          .where(eq(schema.playerProfiles.identityKey, me));
      }
      // Leaderboards read the photo from stats rows: update them now or
      // the new photo would not show there until after the next game.
      await db0
        .update(schema.playerStats)
        .set({ avatarKey: key, updatedAt: new Date() })
        .where(eq(schema.playerStats.identityKey, me));
      await db0
        .update(schema.dailyStats)
        .set({ avatarKey: key, updatedAt: new Date() })
        .where(eq(schema.dailyStats.identityKey, me));
      let room: RoomView | null = null;
      if (args.code) {
        const loaded = await loadRoom(ctx, args.code);
        const seat = loaded.state.players.findIndex((p) => p.key === me);
        const player = seat >= 0 ? loaded.state.players[seat] : undefined;
        const spec = loaded.state.spectators.find((s) => s.key === me);
        if (player) {
          player.avatarKey = key;
          emit(loaded.state, "avatar", `${player.name} নিজের ছবি অ্যাভাটার বানাল!`, seat, null);
          await saveRoom(ctx, loaded.row, loaded.state);
        } else if (spec) {
          spec.avatarKey = key;
          await saveRoom(ctx, loaded.row, loaded.state);
        }
        room = await roomView(ctx, loaded.row, loaded.state, me);
      }
      ctx.invalidateQueries();
      return { avatarKey: key, avatarUrl, room };
    },
  }),

  clearAvatar: defineAction({
    description: "Removes the player's uploaded photo avatar, falling back to the emoji avatar.",
    request: z.object({ clientKey, code: codeInput.optional() }),
    response: z.object({ room: roomViewSchema.nullable() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      // Clearing must reach the friend directory and leaderboard too,
      // not only this device's local copy.
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.playerProfiles)
        .set({ avatarKey: null, updatedAt: new Date() })
        .where(eq(schema.playerProfiles.identityKey, me));
      await db
        .update(schema.playerStats)
        .set({ avatarKey: null, updatedAt: new Date() })
        .where(eq(schema.playerStats.identityKey, me));
      await db
        .update(schema.dailyStats)
        .set({ avatarKey: null, updatedAt: new Date() })
        .where(eq(schema.dailyStats.identityKey, me));
      // Old chat bubbles carry their own avatarKey copy — clear those
      // too, or the deleted photo kept showing in every room's chat.
      await db
        .update(schema.messages)
        .set({ avatarKey: null })
        .where(eq(schema.messages.senderKey, me));
      let room: RoomView | null = null;
      if (args.code) {
        const loaded = await loadRoom(ctx, args.code);
        const player = loaded.state.players.find((p) => p.key === me);
        const spec = loaded.state.spectators.find((s) => s.key === me);
        if (player) player.avatarKey = null;
        if (spec) spec.avatarKey = null;
        if (player || spec) await saveRoom(ctx, loaded.row, loaded.state);
        room = await roomView(ctx, loaded.row, loaded.state, me);
      }
      ctx.invalidateQueries();
      return { room };
    },
  }),

  leaveRoom: defineAction({
    description: "Leaves the room; mid-game in a friend room the seat is skipped (no bot), in a bot room a bot takes over, and host transfers if needed.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const db = ctx.db<typeof schema>();
      state.spectators = state.spectators.filter((s) => s.key !== me);
      const seat = state.players.findIndex((p) => p.key === me);
      // Leaving a tournament match mid-game is a forfeit: the opponent
      // wins and the bracket advances. The generic path below deleted
      // the room when the opponent was a bot (no humans left), which
      // stranded the bracket on "playing" forever — and re-entering
      // silently recreated a fresh match.
      if (state.tournament && state.phase === "playing" && seat >= 0) {
        const player = state.players[seat] as Player;
        player.left = true;
        const winnerSeat = seat === 0 ? 1 : 0;
        const winner = state.players[winnerSeat];
        emit(
          state,
          "abandoned",
          `${player.name} ম্যাচ ছেড়ে গেল (abandoned) — ${winner?.name ?? "প্রতিপক্ষ"} জিতেছে`,
          seat,
          null,
        );
        finishRound(state, winnerSeat);
        await saveRoom(ctx, row, state);
        return { ok: true };
      }
      if (seat >= 0) {
        const player = state.players[seat] as Player;
        if (state.phase === "playing") {
          player.left = true;
          emit(
            state,
            "abandoned",
            humanOnlyRoom(state)
              ? `${player.name} মাঝপথে খেলা ছেড়ে গেল (abandoned)`
              : `${player.name} মাঝপথে খেলা ছেড়ে গেল (abandoned) — বট চালাবে`,
            seat,
            null,
          );
          settleLeftSeats(state);
        } else {
          splicePlayer(state, seat);
          emit(state, "leave", `${player.name} চলে গেল`, seat, null);
        }
      }
      const humans = state.players.filter((p) => !p.isBot && !p.left);
      if (humans.length === 0) {
        // Abandoned mid-round with nobody left: the room is deleted below,
        // so record the abandoned game in the leaver's history first.
        const leaver = seat >= 0 ? state.players[seat] : undefined;
        if (state.phase === "playing" && leaver && !leaver.isBot) {
          try {
            await recordAbandoned(ctx, leaver);
          } catch {
            /* history record is best-effort; leaving must still work */
          }
        }
        // Conditional delete: if someone joined in the same instant, the
        // stored state changed and the room must survive for them.
        const deleted = await db
          .delete(schema.rooms)
          .where(and(eq(schema.rooms.id, row.id), eq(schema.rooms.state, row.state)))
          .returning({ id: schema.rooms.id });
        if (deleted.length === 0) throw new Error(CONFLICT_MSG);
        await db.delete(schema.messages).where(eq(schema.messages.roomId, row.id));
        await db
          .delete(schema.voiceSignals)
          .where(eq(schema.voiceSignals.roomCode, row.code));
        ctx.invalidateQueries();
        return { ok: true };
      }
      // Save the departure first, then transfer the host key guarded by
      // the just-saved state: transferring first left the room with a
      // new host but the leaver still seated when the save conflicted.
      await saveRoom(ctx, row, state);
      if (row.hostKey === me) {
        const nextHost = humans[0] as Player;
        await db
          .update(schema.rooms)
          .set({ hostKey: nextHost.key })
          .where(
            and(eq(schema.rooms.id, row.id), eq(schema.rooms.state, row.state)),
          );
      }
      return { ok: true };
    },
  }),
  // ---------------------------------------------------------- tournament
  createTournament: defineAction({
    description: "Creates a 2, 3 or 4 player single-elimination UNO tournament; the caller is the first entrant.",
    request: z.object({
      clientKey,
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput,
      title: z.string().trim().min(1).max(40).default("UNO টুর্নামেন্ট"),
      size: z.union([z.literal(2), z.literal(3), z.literal(4)]).default(4),
      bestOf: z.union([z.literal(1), z.literal(3), z.literal(5)]).default(3),
      format: z.enum(["duel", "ffa"]).default("duel"),
      // Host sets the tournament's point values at creation.
      pointGameWin: z.number().int().min(1).max(1000).default(10),
      pointSeriesWin: z.number().int().min(0).max(1000).default(15),
      pointChampion: z.number().int().min(0).max(10000).default(100),
      pointStreak2: z.number().int().min(0).max(1000).default(5),
      pointStreak3: z.number().int().min(0).max(1000).default(10),
      pointComeback: z.number().int().min(0).max(1000).default(10),
      pointSweep: z.number().int().min(0).max(1000).default(10),
      pointMvp: z.number().int().min(0).max(1000).default(10),
      pointPlace2: z.number().int().min(0).max(1000).default(5),
      pointPlace3: z.number().int().min(0).max(1000).default(2),
      pointPlace4: z.number().int().min(0).max(1000).default(0),
    }),
    response: z.object({ code: z.string(), tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      // Register the directory profile too, or the host has no public
      // id (no add-friend button) until some other screen polls it in.
      const photoKey = await validAvatarKey(ctx, args.avatarKey);
      const profile = await upsertProfile(ctx, me, args.name, args.avatar, photoKey);
      const t: TournamentState = {
        name: args.title,
        size: args.size,
        phase: "open",
        entrants: [
          {
            key: me,
            name: args.name,
            avatar: args.avatar,
            avatarKey: photoKey ?? profile.avatarKey ?? null,
            isBot: false,
          },
        ],
        matches: [],
        champion: null,
        lastBotAdvance: 0,
        // 2 players: always 5 games, most points wins.
        bestOf: args.size === 2 ? 5 : args.bestOf,
        format: args.size === 2 ? "duel" : args.format,
        pointRules: {
          gameWin: args.pointGameWin,
          seriesWin: args.pointSeriesWin,
          championBonus: args.pointChampion,
          streak2: args.pointStreak2,
          streak3: args.pointStreak3,
          comeback: args.pointComeback,
          sweep: args.pointSweep,
          mvp: args.pointMvp,
          place2: args.pointPlace2,
          place3: args.pointPlace3,
          place4: args.pointPlace4,
        },
        bonusAwarded: false,
        stage: 0,
      };
      let row: TournamentRow | undefined;
      for (let attempt = 0; attempt < 8 && !row; attempt++) {
        const inserted = await db
          .insert(schema.tournaments)
          .values({
            code: makeCode(),
            hostKey: me,
            phase: t.phase,
            state: JSON.stringify(t),
          })
          .onConflictDoNothing()
          .returning();
        row = inserted[0];
      }
      if (!row) throw new Error("টুর্নামেন্ট তৈরি করা গেল না, আবার চেষ্টা করো");
      ctx.invalidateQueries();
      return { code: row.code, tournament: await tournamentView(ctx, row, t, me) };
    },
  }),

  getTournament: defineAction({
    description: "Returns the tournament bracket and entrants; also advances bot-vs-bot matches a few moves.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ tournament: tournamentViewSchema.nullable() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      try {
        const { row, t } = await loadTournament(ctx, args.code);
        try {
          await advanceTournamentBots(ctx, row, t);
        } catch {
          /* bracket still readable; next poll retries the advance */
        }
        return { tournament: await tournamentView(ctx, row, t, me) };
      } catch (e) {
        if (e instanceof Error && e.message.startsWith("টুর্নামেন্ট পাওয়া যায়নি"))
          return { tournament: null };
        throw e;
      }
    },
  }),

  joinTournament: defineAction({
    description: "Joins an open tournament as an entrant if a seat is free.",
    request: z.object({
      clientKey,
      code: codeInput,
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput,
    }),
    response: z.object({ code: z.string(), tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      const photoKey = await validAvatarKey(ctx, args.avatarKey);
      const profile = await upsertProfile(ctx, me, args.name, args.avatar, photoKey);
      // A device without the photo key must not wipe the photo (same
      // guard as rooms/friends).
      const effectivePhotoKey = photoKey ?? profile.avatarKey ?? null;
      const existing = t.entrants.find((e) => e.key === me);
      if (existing) {
        existing.name = args.name;
        existing.avatar = args.avatar;
        existing.avatarKey = effectivePhotoKey;
      } else {
        if (t.phase !== "open") throw new Error("টুর্নামেন্ট ইতিমধ্যে শুরু হয়ে গেছে");
        if (t.entrants.length >= t.size) throw new Error("টুর্নামেন্ট ভরে গেছে");
        t.entrants.push({
          key: me,
          name: args.name,
          avatar: args.avatar,
          avatarKey: effectivePhotoKey,
          isBot: false,
        });
      }
      await saveTournament(ctx, row, t);
      return { code: row.code, tournament: await tournamentView(ctx, row, t, me) };
    },
  }),

  addTournamentBot: defineAction({
    description: "Host adds a bot entrant to fill an open tournament seat.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      if (row.hostKey !== me) throw new Error("শুধু হোস্ট বট যোগ করতে পারবে");
      if (t.phase !== "open") throw new Error("টুর্নামেন্ট ইতিমধ্যে শুরু হয়ে গেছে");
      if (t.entrants.length >= t.size) throw new Error("সব সিট ভরে গেছে");
      const used = new Set(t.entrants.map((e) => e.name));
      const idx = BOT_NAMES.findIndex((n) => !used.has(n));
      const i = idx >= 0 ? idx : t.entrants.length;
      t.entrants.push({
        key: `bot:${Math.random().toString(36).slice(2, 10)}`,
        name: BOT_NAMES[i % BOT_NAMES.length] as string,
        avatar: BOT_AVATARS[i % BOT_AVATARS.length] as string,
        avatarKey: null,
        isBot: true,
      });
      await saveTournament(ctx, row, t);
      return { tournament: await tournamentView(ctx, row, t, me) };
    },
  }),

  removeTournamentEntrant: defineAction({
    description: "Host removes a bot or player from an open tournament lobby (e.g. a bot added by mistake).",
    request: z.object({
      clientKey,
      code: codeInput,
      entrantIndex: z.number().int().min(0).max(7),
    }),
    response: z.object({ tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      if (row.hostKey !== me) throw new Error("শুধু হোস্ট সরাতে পারবে");
      if (t.phase !== "open") throw new Error("টুর্নামেন্ট ইতিমধ্যে শুরু হয়ে গেছে");
      const target = t.entrants[args.entrantIndex];
      if (!target) throw new Error("এই সিটে কেউ নেই");
      if (target.key === me) throw new Error("নিজেকে সরানো যাবে না");
      t.entrants.splice(args.entrantIndex, 1);
      await saveTournament(ctx, row, t);
      return { tournament: await tournamentView(ctx, row, t, me) };
    },
  }),

  startTournament: defineAction({
    description: "Host starts a full tournament: entrants are shuffled into the bracket.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      if (row.hostKey !== me) throw new Error("শুধু হোস্ট টুর্নামেন্ট শুরু করতে পারবে");
      if (t.phase !== "open") throw new Error("টুর্নামেন্ট ইতিমধ্যে শুরু হয়ে গেছে");
      if (t.entrants.length < t.size)
        throw new Error(`আগে সব সিট ভরো (${t.entrants.length}/${t.size}) — বট যোগ করতে পারো`);
      t.entrants = shuffle(t.entrants);
      t.matches =
        t.format === "ffa"
          ? [
              {
                id: "ffa0",
                round: 0,
                slot: 0,
                a: 0,
                b: 1,
                winner: null,
                roomCode: null,
                status: "ready" as const,
                winsA: 0,
                winsB: 0,
                stage: 0,
                history: [],
                placements: [],
                powerAll: [],
              },
            ]
          : buildMatches(t.size, t.entrants);
      t.phase = "playing";
      await saveTournament(ctx, row, t);
      try {
        await advanceTournamentBots(ctx, row, t);
      } catch {
        /* started; the bracket poll drives bot matches from here */
      }
      return { tournament: await tournamentView(ctx, row, t, me) };
    },
  }),

  playTournamentMatch: defineAction({
    description: "Opens the caller's tournament match room (creating it if needed) and returns the room to enter.",
    request: z.object({ clientKey, code: codeInput, matchId: z.string().min(1).max(20) }),
    response: z.object({ code: z.string(), room: roomViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row: tRow, t } = await loadTournament(ctx, args.code);
      const match = t.matches.find((m) => m.id === args.matchId);
      if (!match) throw new Error("ম্যাচ পাওয়া যায়নি");
      if (match.status === "done") throw new Error("এই ম্যাচ শেষ হয়ে গেছে");
      if (match.a === null || match.b === null) throw new Error("প্রতিপক্ষ এখনো ঠিক হয়নি");
      const myEntrant = t.entrants.findIndex((e) => e.key === me);
      if (t.format === "ffa") {
        if (myEntrant < 0 && tRow.hostKey !== me)
          throw new Error("এটা তোমার ম্যাচ না");
        const { row, state } = await ensureFfaRoom(ctx, tRow, t, match);
        if (markTournamentEntered(state, me)) {
          try {
            await saveRoom(ctx, row, state);
          } catch {
            /* concurrent entry already saved */
          }
        }
        return { code: row.code, room: await roomView(ctx, row, state, me) };
      }
      if (myEntrant !== match.a && myEntrant !== match.b && tRow.hostKey !== me)
        throw new Error("এটা তোমার ম্যাচ না");
      // A non-participant host may watch a match that already started, but
      // opening it must not create the room — that would start the turn
      // timer before either player is at the table.
      if (myEntrant !== match.a && myEntrant !== match.b && !match.roomCode)
        throw new Error("ম্যাচ এখনো শুরু হয়নি — খেলোয়াড়রা ঢুকলেই শুরু হবে");
      const { row, state } = await ensureMatchRoom(ctx, tRow, t, match);
      if (markTournamentEntered(state, me)) {
        try {
          await saveRoom(ctx, row, state);
        } catch {
          /* a concurrent entry already saved; the room poll reconciles */
        }
      }
      return { code: row.code, room: await roomView(ctx, row, state, me) };
    },
  }),

  leaveTournament: defineAction({
    description: "Leaves an open tournament; the host leaving deletes it.",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      const db = ctx.db<typeof schema>();
      if (row.hostKey === me && t.phase === "open") {
        await db.delete(schema.tournaments).where(eq(schema.tournaments.id, row.id));
        ctx.invalidateQueries();
        return { ok: true };
      }
      if (t.phase !== "open") throw new Error("টুর্নামেন্ট চলছে — এখন ছাড়া যাবে না");
      t.entrants = t.entrants.filter((e) => e.key !== me);
      await saveTournament(ctx, row, t);
      return { ok: true };
    },
  }),

  rematchTournament: defineAction({
    description: "Host restarts a finished tournament with the same entrants (rematch after losing).",
    request: z.object({ clientKey, code: codeInput }),
    response: z.object({ tournament: tournamentViewSchema }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, t } = await loadTournament(ctx, args.code);
      if (row.hostKey !== me) throw new Error("শুধু হোস্ট rematch শুরু করতে পারবে");
      if (t.phase !== "finished")
        throw new Error("টুর্নামেন্ট শেষ হলেই rematch হবে");
      t.entrants = shuffle(t.entrants);
      t.matches =
        t.format === "ffa"
          ? [
              {
                id: "ffa0",
                round: 0,
                slot: 0,
                a: 0,
                b: 1,
                winner: null,
                roomCode: null,
                status: "ready" as const,
                winsA: 0,
                winsB: 0,
                stage: 0,
                history: [],
                placements: [],
                powerAll: [],
              },
            ]
          : buildMatches(t.size, t.entrants);
      t.champion = null;
      t.bonusAwarded = false;
      t.stage = 0;
      t.phase = "playing";
      await saveTournament(ctx, row, t);
      try {
        await advanceTournamentBots(ctx, row, t);
      } catch {
        /* bracket poll drives bot matches from here */
      }
      return { tournament: await tournamentView(ctx, row, t, me) };
    },
  }),

  // ---------------------------------------------------------- voice chat
  // Realtime WebRTC voice: the server only relays signaling (offer/answer/
  // ICE) and presence heartbeats between seats; audio flows peer-to-peer.
  voiceSignal: defineAction({
    description: "Relays one WebRTC voice signaling message (offer, answer, ICE, restart request, mic-reset request, presence, leave) to another seat; spectators use seats 100+ and may listen in.",
    request: z.object({
      clientKey,
      code: codeInput,
      toSeat: z.number().int().min(-1).max(119),
      kind: z.enum(["offer", "answer", "ice", "restart", "presence", "leave", "bye", "mic-reset"]),
      payload: z.string().max(30000).default(""),
    }),
    response: z.object({ ok: z.literal(true), id: z.number() }),
    async handler(ctx, args): Promise<{ ok: true; id: number }> {
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const seat = voiceSeatFor(state, me);
      if (seat < 0) throw new Error("আগে রুমে যোগ দাও, তারপর ভয়েসে আসো");
      const targetExists =
        args.toSeat === -1 ||
        (args.toSeat >= 100
          ? !!state.spectators[args.toSeat - 100]
          : !!state.players[args.toSeat]);
      if (!targetExists) throw new Error("ওই সিটে কেউ নেই");
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.voiceSignals)
        .values({
          roomCode: row.code,
          fromSeat: seat,
          toSeat: args.toSeat,
          kind: args.kind,
          payload: args.payload,
        })
        .returning();
      // Prune stale signals for this room — but not on every presence
      // heartbeat (one delete scan per player every 3s was pure load on
      // the free server and delayed real signaling). Setup traffic and
      // every 50th row keep the table trimmed.
      const insertedId = inserted[0]?.id ?? 0;
      if (args.kind !== "presence" || insertedId % 50 === 0) {
        await db
          .delete(schema.voiceSignals)
          .where(
            and(
              eq(schema.voiceSignals.roomCode, row.code),
              lt(schema.voiceSignals.createdAt, new Date(Date.now() - 5 * 60 * 1000)),
            ),
          );
      }
      return { ok: true, id: insertedId };
    },
  }),

  voiceSignals: defineAction({
    description: "Polls new voice signaling messages addressed to the caller (offer, answer, ICE, restart, leave) and reports the room's latest signal id so a joining client can skip stale signaling.",
    request: z.object({
      clientKey,
      code: codeInput,
      sinceId: z.number().int().min(0).default(0),
    }),
    response: z.object({
      mySeat: z.number(),
      // Last signal id scanned (including other seats' traffic), so the
      // poller can advance past rows filtered out for it instead of
      // re-scanning the same window forever and missing newer signals.
      nextSince: z.number(),
      // Newest signal id in the room. A client joining voice starts from
      // here — replaying old offers/ICE/leave rows from before it joined
      // poisoned the peer connection and left the call silent.
      latestId: z.number(),
      signals: z.array(
        z.object({
          id: z.number(),
          fromSeat: z.number(),
          toSeat: z.number(),
          kind: z.string(),
          payload: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const { row, state } = await loadRoom(ctx, args.code);
      const seat = voiceSeatFor(state, me);
      const db = ctx.db<typeof schema>();
      // Filter in SQL, not after fetching: the old query took the oldest
      // 200 rows after sinceId — presence heartbeats included — so a
      // client that fell behind (background tab, slow net) waited many
      // polls while real offers/answers/ICE sat buried behind hundreds
      // of heartbeats. Presence is read from the room view, never here.
      const rows =
        seat < 0
          ? []
          : await db
              .select()
              .from(schema.voiceSignals)
              .where(
                and(
                  eq(schema.voiceSignals.roomCode, row.code),
                  gt(schema.voiceSignals.id, args.sinceId),
                  ne(schema.voiceSignals.kind, "presence"),
                  ne(schema.voiceSignals.fromSeat, seat),
                  or(
                    eq(schema.voiceSignals.toSeat, seat),
                    eq(schema.voiceSignals.kind, "leave"),
                  ),
                ),
              )
              .orderBy(schema.voiceSignals.id)
              .limit(200);
      const latestRows = await db
        .select({ id: schema.voiceSignals.id })
        .from(schema.voiceSignals)
        .where(eq(schema.voiceSignals.roomCode, row.code))
        .orderBy(desc(schema.voiceSignals.id))
        .limit(1);
      return {
        mySeat: seat,
        nextSince: rows.length > 0 ? (rows[rows.length - 1]?.id ?? args.sinceId) : args.sinceId,
        latestId: latestRows[0]?.id ?? args.sinceId,
        signals: rows
          .filter(
            (r) =>
              seat >= 0 &&
              r.fromSeat !== seat &&
              // Presence is read from the room view, not the signal poll:
              // heartbeats flooded the poll and buried real offers/ICE.
              r.kind !== "presence" &&
              (r.toSeat === seat || r.kind === "leave"),
          )
          .map((r) => ({
            id: r.id,
            fromSeat: r.fromSeat,
            toSeat: r.toSeat,
            kind: r.kind,
            payload: r.payload,
          })),
      };
    },
  }),
  // ------------------------------------------------------------ friends

  getPushConfig: defineAction({
    description: "Returns the VAPID public key the client needs to subscribe to Web Push invite notifications.",
    request: z.object({ clientKey }),
    response: z.object({ vapidPublicKey: z.string() }),
    async handler(ctx) {
      const keys = await getVapidKeys(ctx);
      return { vapidPublicKey: keys.publicKey };
    },
  }),

  savePushSubscription: defineAction({
    description: "Saves this device's Web Push subscription so friend invites notify the phone even when the game is closed.",
    request: z.object({
      clientKey,
      endpoint: z.string().url().max(600),
      p256dh: z.string().min(20).max(200),
      auth: z.string().min(8).max(100),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      if (!isAllowedPushEndpoint(args.endpoint))
        throw new Error("এই ডিভাইসে নোটিফিকেশন চালু করা গেল না");
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.endpoint, args.endpoint))
        .limit(1);
      if (existing[0]) {
        await db
          .update(schema.pushSubscriptions)
          .set({
            identityKey: me,
            p256dh: args.p256dh,
            auth: args.auth,
            updatedAt: new Date(),
          })
          .where(eq(schema.pushSubscriptions.id, existing[0].id));
      } else {
        await db.insert(schema.pushSubscriptions).values({
          identityKey: me,
          endpoint: args.endpoint,
          p256dh: args.p256dh,
          auth: args.auth,
        });
      }
      return { ok: true };
    },
  }),

  removePushSubscription: defineAction({
    description: "Removes this device's Web Push subscription.",
    request: z.object({ clientKey, endpoint: z.string().url().max(600) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.pushSubscriptions)
        .where(
          and(
            eq(schema.pushSubscriptions.identityKey, me),
            eq(schema.pushSubscriptions.endpoint, args.endpoint),
          ),
        );
      return { ok: true };
    },
  }),

  saveFcmToken: defineAction({
    description:
      "Saves the Android app's FCM registration token so friend invites notify the phone even when the game is closed.",
    request: z.object({
      clientKey,
      token: z.string().trim().min(20).max(512).regex(/^[A-Za-z0-9_\-:.]+$/),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.fcmTokens)
        .where(eq(schema.fcmTokens.token, args.token))
        .limit(1);
      if (existing[0]) {
        await db
          .update(schema.fcmTokens)
          .set({ identityKey: me, updatedAt: new Date() })
          .where(eq(schema.fcmTokens.id, existing[0].id));
      } else {
        await db.insert(schema.fcmTokens).values({
          identityKey: me,
          token: args.token,
          platform: "android",
        });
      }
      return { ok: true };
    },
  }),

  removeFcmToken: defineAction({
    description: "Removes the Android app's FCM registration token.",
    request: z.object({
      clientKey,
      token: z.string().trim().min(20).max(512),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.fcmTokens)
        .where(
          and(
            eq(schema.fcmTokens.identityKey, me),
            eq(schema.fcmTokens.token, args.token),
          ),
        );
      return { ok: true };
    },
  }),

  keepRenderAwake: defineAction({
    description:
      "Pings the public Render deployment of this game so the free-tier service never sleeps and players never see Render's APPLICATION LOADING / SERVICE WAKING UP page. Scheduled every 10 minutes; harmless no-op elsewhere.",
    request: z.object({}),
    response: z.object({ ok: z.boolean(), status: z.number() }),
    async handler() {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 25_000);
        try {
          const response = await fetch(
            "https://uno-multiplayer-fimr.onrender.com/",
            { signal: controller.signal },
          );
          return { ok: response.ok, status: response.status };
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // Even a timed-out ping counts as traffic and wakes Render.
        return { ok: false, status: 0 };
      }
    },
  }),

  getAccountConfig: defineAction({
    description:
      "Returns whether Gmail (Google) sign-in is configured on this server, the public OAuth client ID the sign-in button needs, and the Google account linked to this device's identity, if any.",
    request: z.object({ clientKey }),
    response: z.object({
      configured: z.boolean(),
      clientId: z.string().nullable(),
      fcmConfigured: z.boolean(),
      isOwner: z.boolean(),
      account: z
        .object({
          email: z.string(),
          name: z.string(),
          picture: z.string().nullable(),
        })
        .nullable(),
      // Username+password account linked to this identity, if any.
      usernameAccount: z.object({ username: z.string() }).nullable(),
      // True for guest (phone/browser) identities — the ones username
      // and Gmail accounts can attach to. Owner/peer identities
      // already persist through Muse itself.
      isGuest: z.boolean(),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const linked = (
        await db
          .select()
          .from(schema.googleAccounts)
          .where(eq(schema.googleAccounts.identityKey, me))
          .limit(1)
      )[0];
      const usernameLinked = (
        await db
          .select()
          .from(schema.userAccounts)
          .where(eq(schema.userAccounts.identityKey, me))
          .limit(1)
      )[0];
      const clientId = await googleClientId(ctx);
      return {
        configured: clientId !== null,
        clientId,
        fcmConfigured: (await fcmServiceAccount(ctx)) !== null,
        isOwner: ctx.viewer?.isOwner === true,
        account: linked
          ? { email: linked.email, name: linked.name, picture: linked.picture }
          : null,
        usernameAccount: usernameLinked
          ? { username: usernameLinked.username }
          : null,
        isGuest: me.startsWith("guest:"),
      };
    },
  }),

  signInWithGoogle: defineAction({
    description:
      "Verifies a Google ID token server-side and links that Gmail account to the caller's game identity, or returns the identity the account already owns so this device adopts it (stats/friends/profile follow across devices). Guest data on this device is merged in, never dropped.",
    request: z.object({
      clientKey,
      idToken: z.string().min(50).max(4000),
    }),
    response: z.object({
      ok: z.boolean(),
      // Raw client key this device should store and reload with, when
      // the account already owned a different identity. Null = this
      // device's identity was linked as-is, nothing to change.
      adoptClientKey: z.string().nullable(),
      account: z.object({
        email: z.string(),
        name: z.string(),
        picture: z.string().nullable(),
      }),
    }),
    async handler(ctx, args) {
      const clientId = await googleClientId(ctx);
      if (!clientId)
        throw new Error("এই সার্ভারে Gmail account এখনো চালু হয়নি");
      const me = identityKey(ctx, args.clientKey);
      if (!me.startsWith("guest:"))
        throw new Error("এখানে তুমি আগেই account দিয়ে ঢুকে আছো");
      const claims = await verifyGoogleIdToken(args.idToken, clientId);
      const db = ctx.db<typeof schema>();
      const existing = (
        await db
          .select()
          .from(schema.googleAccounts)
          .where(eq(schema.googleAccounts.googleSub, claims.sub))
          .limit(1)
      )[0];
      const account = {
        email: claims.email,
        name: claims.name,
        picture: claims.picture,
      };
      if (!existing) {
        // First sign-in: link this device's identity (and all its
        // existing stats/friends) to the Gmail account. If this
        // identity was linked to a different Google account, that
        // link is replaced — one identity, one account.
        await db
          .delete(schema.googleAccounts)
          .where(eq(schema.googleAccounts.identityKey, me));
        await db.insert(schema.googleAccounts).values({
          googleSub: claims.sub,
          identityKey: me,
          email: claims.email,
          name: claims.name,
          picture: claims.picture,
        });
        return { ok: true, adoptClientKey: null, account };
      }
      await db
        .update(schema.googleAccounts)
        .set({
          email: claims.email,
          name: claims.name,
          picture: claims.picture,
          updatedAt: new Date(),
        })
        .where(eq(schema.googleAccounts.googleSub, claims.sub));
      if (existing.identityKey === me)
        return { ok: true, adoptClientKey: null, account };
      // Known account on a new device: fold this device's guest data
      // into the account identity, then hand the device that identity
      // to store — from here its stats/friends/profile are the
      // account's, on every device that signs in.
      await mergeIdentityInto(ctx, me, existing.identityKey);
      const adoptClientKey = existing.identityKey.startsWith("guest:")
        ? existing.identityKey.slice("guest:".length)
        : null;
      return { ok: true, adoptClientKey, account };
    },
  }),

  unlinkGoogleAccount: defineAction({
    description:
      "Removes the Gmail account link from this device's identity. Game data stays on this device; signing in again later re-links it.",
    request: z.object({ clientKey }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.googleAccounts)
        .where(eq(schema.googleAccounts.identityKey, me));
      return { ok: true };
    },
  }),

  createUsernameAccount: defineAction({
    description:
      "Creates a username + password account (Gmail-free save) linked to this device's guest identity, so all its existing score/friends/profile become the account's. The password is stored only as a salted PBKDF2 hash. Logging in with the same username+password on any phone/browser restores everything.",
    request: z.object({
      clientKey,
      username: z.string().trim().min(3).max(20),
      password: z.string().min(4).max(64),
    }),
    response: z.object({ ok: z.boolean(), username: z.string() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      if (!me.startsWith("guest:"))
        throw new Error(
          "এখানে তোমার অ্যাকাউন্ট এমনিতেই সেভ থাকে — username account phone/browser-এ গেম খুলে বানাও",
        );
      const { username, key } = checkedUsername(args.username);
      const db = ctx.db<typeof schema>();
      const mine = (
        await db
          .select()
          .from(schema.userAccounts)
          .where(eq(schema.userAccounts.identityKey, me))
          .limit(1)
      )[0];
      if (mine)
        throw new Error(
          `তোমার ইতিমধ্যে @${mine.username} account আছে — ওটা দিয়েই login করো`,
        );
      const taken = (
        await db
          .select()
          .from(schema.userAccounts)
          .where(eq(schema.userAccounts.usernameKey, key))
          .limit(1)
      )[0];
      if (taken)
        throw new Error("এই username অন্য কেউ নিয়েছে — আরেকটা বাছো");
      await db.insert(schema.userAccounts).values({
        usernameKey: key,
        username,
        identityKey: me,
        passwordHash: await hashPassword(args.password),
      });
      return { ok: true, username };
    },
  }),

  loginUsernameAccount: defineAction({
    description:
      "Logs in with username + password and returns the account identity's client key for this device to adopt (score/friends/profile follow). This device's guest data is merged into the account, never dropped. Repeated wrong passwords lock the account for a few minutes.",
    request: z.object({
      clientKey,
      username: z.string().trim().min(3).max(20),
      password: z.string().min(4).max(64),
    }),
    response: z.object({
      ok: z.boolean(),
      username: z.string(),
      adoptClientKey: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      if (!me.startsWith("guest:"))
        throw new Error(
          "এখানে তুমি আগেই account দিয়ে ঢুকে আছো — username login phone/browser-এর জন্য",
        );
      const { key } = checkedUsername(args.username);
      const db = ctx.db<typeof schema>();
      const account = (
        await db
          .select()
          .from(schema.userAccounts)
          .where(eq(schema.userAccounts.usernameKey, key))
          .limit(1)
      )[0];
      // Same message for unknown username and wrong password.
      const wrong = new Error("Username বা password ভুল — আবার দেখে দাও");
      if (!account) {
        // Burn the same hashing time so timing doesn't reveal
        // whether the username exists.
        await hashPassword(args.password);
        throw wrong;
      }
      const now = Date.now();
      if (account.lockedUntil && account.lockedUntil.getTime() > now) {
        const minutes = Math.max(
          1,
          Math.ceil((account.lockedUntil.getTime() - now) / 60000),
        );
        throw new Error(
          `অনেকবার ভুল password হয়েছে — ${minutes} মিনিট পরে আবার চেষ্টা করো`,
        );
      }
      if (!(await verifyPassword(args.password, account.passwordHash))) {
        const failed = account.failedAttempts + 1;
        await db
          .update(schema.userAccounts)
          .set({
            failedAttempts: failed >= 5 ? 0 : failed,
            lockedUntil:
              failed >= 5 ? new Date(now + 5 * 60_000) : account.lockedUntil,
            updatedAt: new Date(),
          })
          .where(eq(schema.userAccounts.usernameKey, key));
        throw wrong;
      }
      await db
        .update(schema.userAccounts)
        .set({ failedAttempts: 0, lockedUntil: null, updatedAt: new Date() })
        .where(eq(schema.userAccounts.usernameKey, key));
      if (account.identityKey === me)
        return { ok: true, username: account.username, adoptClientKey: null };
      await mergeIdentityInto(ctx, me, account.identityKey);
      const adoptClientKey = account.identityKey.startsWith("guest:")
        ? account.identityKey.slice("guest:".length)
        : null;
      return { ok: true, username: account.username, adoptClientKey };
    },
  }),

  setGoogleClientId: defineAction({
    description:
      "Owner only: saves (or clears, with an empty string) the Google OAuth web client ID that turns on Gmail sign-in for guest players in Android and desktop browsers. The owner creates the client ID in Google Cloud Console with this game's origin as an authorized JavaScript origin, then hands the ID to Muse to save here.",
    request: z.object({ clientId: z.string().max(120) }),
    response: z.object({ configured: z.boolean() }),
    async handler(ctx, args) {
      // The owner in the page, or the owner's own Muse acting for them
      // (the owner hands Muse the client ID in chat). Peers, guests and
      // schedules never qualify.
      const v = ctx.viewer;
      const ownerOrOwnersAgent =
        v?.isOwner === true ||
        (v?.source === "local" && v.delegate === "agent" && !v.onBehalfOf);
      if (!ownerOrOwnersAgent)
        throw new Error("শুধু গেমের মালিকই এটা বদলাতে পারবে");
      const value = args.clientId.trim();
      if (value && !GOOGLE_CLIENT_ID_RE.test(value))
        throw new Error("Client ID-টা ঠিক ফরম্যাটে নেই (....apps.googleusercontent.com)");
      const db = ctx.db<typeof schema>();
      if (!value) {
        await db
          .insert(schema.serverConfig)
          .values({ key: "google_client_id", value: "" })
          .onConflictDoUpdate({
            target: schema.serverConfig.key,
            set: { value: "" },
          });
      } else {
        await db
          .insert(schema.serverConfig)
          .values({ key: "google_client_id", value })
          .onConflictDoUpdate({
            target: schema.serverConfig.key,
            set: { value },
          });
      }
      ctx.invalidateQueries();
      return { configured: value.length > 0 };
    },
  }),

  setFcmServiceAccount: defineAction({
    description:
      "Owner only: saves the Firebase Admin SDK service-account JSON (secret) server-side so friend invites can push to the Android app via FCM even when the game is closed. The credential is stored only in server_config and never returned to any client.",
    request: z.object({ serviceAccountJson: z.string().max(20000) }),
    response: z.object({ configured: z.boolean(), projectId: z.string() }),
    async handler(ctx, args) {
      const v = ctx.viewer;
      const ownerOrOwnersAgent =
        v?.isOwner === true ||
        (v?.source === "local" && v.delegate === "agent" && !v.onBehalfOf);
      if (!ownerOrOwnersAgent)
        throw new Error("শুধু গেমের মালিকই এটা বদলাতে পারবে");
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(args.serviceAccountJson) as Record<
          string,
          unknown
        >;
      } catch {
        throw new Error("JSON file-টা ঠিক নেই");
      }
      const projectId = parsed.project_id;
      const clientEmail = parsed.client_email;
      const privateKey = parsed.private_key;
      if (
        typeof projectId !== "string" ||
        !/^[a-z0-9-]+$/.test(projectId) ||
        typeof clientEmail !== "string" ||
        !clientEmail.includes("@") ||
        typeof privateKey !== "string" ||
        !privateKey.includes("BEGIN PRIVATE KEY")
      )
        throw new Error(
          "এটা Firebase Admin SDK service account JSON নয় (project_id/client_email/private_key নেই)",
        );
      const db = ctx.db<typeof schema>();
      const value = JSON.stringify({
        project_id: projectId,
        client_email: clientEmail,
        private_key: privateKey,
      });
      await db
        .insert(schema.serverConfig)
        .values({ key: "fcm_service_account", value })
        .onConflictDoUpdate({
          target: schema.serverConfig.key,
          set: { value },
        });
      fcmTokenCache = null;
      fcmTokenFailureUntil = 0;
      return { configured: true, projectId };
    },
  }),

  getFriends: defineAction({
    description:
      "Registers/refreshes the caller's player profile (presence heartbeat) and returns friends, incoming/outgoing friend requests, and pending game invites.",
    request: z.object({
      clientKey,
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput,
      // This device's connection feels slow (poll latency / network
      // type): stored so the table can badge this player's photo.
      netSlow: z.boolean().optional(),
      // Friends this device remembers. After a server database wipe the
      // list re-links itself from both phones' backups — the friend
      // list must never come back empty just because the server
      // restarted. Optional so older clients keep working.
      savedFriends: z
        .array(
          z.object({
            publicId: z.string().trim().min(4).max(20),
            name: z.string().trim().min(1).max(24),
            avatar: z.string().min(1).max(8),
          }),
        )
        .max(100)
        .optional(),
    }),
    response: z.object({
      myPublicId: z.string(),
      // Caller's current photo, so an expired local URL refreshes and a
      // photo set on another device appears here too.
      myAvatarKey: z.string().nullable(),
      myAvatarUrl: z.string().nullable(),
      friends: z.array(friendPersonSchema),
      incomingRequests: z.array(friendPersonSchema),
      outgoingRequests: z.array(friendPersonSchema),
      invites: z.array(
        z.object({
          id: z.number(),
          from: friendPersonSchema,
          playerCount: z.number(),
          maxPlayers: z.number(),
          phase: z.string(),
          expiresAt: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const myProfile = await upsertProfile(
        ctx,
        me,
        args.name,
        args.avatar,
        await validAvatarKey(ctx, args.avatarKey),
      );
      if (typeof args.netSlow === "boolean") {
        await db
          .update(schema.playerProfiles)
          .set({ netSlow: args.netSlow ? 1 : 0, netAt: new Date() })
          .where(eq(schema.playerProfiles.identityKey, me));
      }
      await restoreSavedFriends(ctx, me, myProfile, args.savedFriends ?? []);
      const rows = await db
        .select()
        .from(schema.friendships)
        .where(
          or(
            eq(schema.friendships.requesterKey, me),
            eq(schema.friendships.addresseeKey, me),
          ),
        )
        .orderBy(desc(schema.friendships.updatedAt));
      const otherKeys = [
        ...new Set(
          rows.map((r) => (r.requesterKey === me ? r.addresseeKey : r.requesterKey)),
        ),
      ];
      const profiles = otherKeys.length
        ? await db
            .select()
            .from(schema.playerProfiles)
            .where(inArray(schema.playerProfiles.identityKey, otherKeys))
        : [];
      const profileByKey = new Map(profiles.map((p) => [p.identityKey, p]));
      const pick = (pred: (r: (typeof rows)[number]) => boolean) =>
        rows
          .filter(pred)
          .map((r) =>
            profileByKey.get(r.requesterKey === me ? r.addresseeKey : r.requesterKey),
          )
          .filter((p): p is ProfileRow => !!p);
      const friends = await friendPeople(ctx, pick((r) => r.status === "accepted"));
      // Available first (online, not in a game — ready to invite),
      // then friends mid-game, then offline by last seen.
      const rank = (p: FriendPerson) =>
        p.online && !p.inGame ? 0 : p.inGame ? 1 : 2;
      friends.sort((a, b) => rank(a) - rank(b) || b.lastSeenAt - a.lastSeenAt);
      const incomingRequests = await friendPeople(
        ctx,
        pick((r) => r.status === "pending" && r.addresseeKey === me),
      );
      const outgoingRequests = await friendPeople(
        ctx,
        pick((r) => r.status === "pending" && r.requesterKey === me),
      );

      // Pending game invites for me; expired ones are cleaned up here.
      const now = new Date();
      await db
        .delete(schema.gameInvites)
        .where(
          and(
            eq(schema.gameInvites.status, "pending"),
            lt(schema.gameInvites.expiresAt, now),
          ),
        );
      const inviteRows = await db
        .select()
        .from(schema.gameInvites)
        .where(
          and(
            eq(schema.gameInvites.toKey, me),
            eq(schema.gameInvites.status, "pending"),
            gt(schema.gameInvites.expiresAt, now),
          ),
        )
        .orderBy(desc(schema.gameInvites.createdAt))
        .limit(10);
      const invites = [];
      for (const inv of inviteRows) {
        let roomInfo: { playerCount: number; maxPlayers: number; phase: string };
        try {
          const { state } = await loadRoom(ctx, inv.roomCode);
          if (state.players.some((p) => p.key === me)) continue;
          // Stale invites that can no longer seat the friend (tournament
          // room, full lobby, removed from that room) never pop up.
          if (state.tournament) continue;
          if (state.removedKeys.includes(me)) continue;
          if (state.phase !== "playing" && state.players.length >= state.settings.maxPlayers)
            continue;
          roomInfo = {
            playerCount: state.players.length,
            maxPlayers: state.settings.maxPlayers,
            phase: state.phase,
          };
        } catch {
          continue; // room is gone; invite is useless
        }
        const fromProfiles = await db
          .select()
          .from(schema.playerProfiles)
          .where(eq(schema.playerProfiles.identityKey, inv.fromKey))
          .limit(1);
        const fromProfile = fromProfiles[0];
        if (!fromProfile) continue;
        const [from] = await friendPeople(ctx, [fromProfile]);
        if (!from) continue;
        invites.push({
          id: inv.id,
          from,
          ...roomInfo,
          expiresAt: inv.expiresAt.getTime(),
        });
      }
      const myAvatarUrls = await avatarUrls(ctx, [myProfile.avatarKey]);
      return {
        myPublicId: myProfile.publicId,
        myAvatarKey: myProfile.avatarKey ?? null,
        myAvatarUrl: myProfile.avatarKey
          ? (myAvatarUrls.get(myProfile.avatarKey) ?? null)
          : null,
        friends,
        incomingRequests,
        outgoingRequests,
        invites,
      };
    },
  }),

  searchPlayers: defineAction({
    description: "Searches players by name to add as friends, with each result's relation to the caller.",
    request: z.object({ clientKey, query: z.string().trim().min(1).max(24) }),
    response: z.object({
      results: z.array(
        friendPersonSchema.extend({
          relation: z.enum(["friend", "pending_out", "pending_in", "none"]),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      // LIKE wildcards in the query would match everyone; SQLite has no
      // default ESCAPE here, so strip them instead of escaping.
      const escaped = args.query.replace(/[%_\\]/g, "");
      if (!escaped) return { results: [] };
      const profiles = await db
        .select()
        .from(schema.playerProfiles)
        .where(
          and(
            ne(schema.playerProfiles.identityKey, me),
            // Saved-friend placeholders are not real, findable players
            // until their owner returns and claims the ID.
            not(like(schema.playerProfiles.identityKey, `${SAVED_PLACEHOLDER_PREFIX}%`)),
            // Name substring, or the exact player ID a friend shared —
            // duplicate names are common, the ID is unambiguous.
            or(
              like(schema.playerProfiles.name, `%${escaped}%`),
              eq(schema.playerProfiles.publicId, escaped.toUpperCase()),
            ),
          ),
        )
        .orderBy(desc(schema.playerProfiles.lastSeenAt))
        .limit(10);
      const people = await friendPeople(ctx, profiles);
      const relations = await relationsFor(
        ctx,
        me,
        profiles.map((p) => p.identityKey),
      );
      return {
        results: people.map((person, i) => ({
          ...person,
          relation: relations.get(profiles[i]?.identityKey ?? "") ?? ("none" as const),
        })),
      };
    },
  }),

  sendFriendRequest: defineAction({
    description:
      "Sends a friend request to a player by public id; if they already requested the caller, accepts theirs instead.",
    request: z.object({ clientKey, publicId: z.string().min(4).max(20) }),
    response: z.object({
      status: z.enum(["pending", "accepted"]),
    }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      if (target.identityKey === me) throw new Error("নিজেকেই বন্ধু করা যাবে না");
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.friendships)
        .where(
          or(
            and(
              eq(schema.friendships.requesterKey, me),
              eq(schema.friendships.addresseeKey, target.identityKey),
            ),
            and(
              eq(schema.friendships.requesterKey, target.identityKey),
              eq(schema.friendships.addresseeKey, me),
            ),
          ),
        )
        .limit(1);
      const row = existing[0];
      if (row) {
        if (row.status === "accepted") return { status: "accepted" as const };
        if (row.addresseeKey === me) {
          // They asked first — sending back means yes.
          await db
            .update(schema.friendships)
            .set({ status: "accepted", updatedAt: new Date() })
            .where(eq(schema.friendships.id, row.id));
          ctx.invalidateQueries();
          return { status: "accepted" as const };
        }
        return { status: "pending" as const };
      }
      await db.insert(schema.friendships).values({
        requesterKey: me,
        addresseeKey: target.identityKey,
        status: "pending",
      });
      ctx.invalidateQueries();
      const myProfiles = await db
        .select()
        .from(schema.playerProfiles)
        .where(eq(schema.playerProfiles.identityKey, me))
        .limit(1);
      await sendPushToUser(ctx, target.identityKey, {
        title: "UNO Multiplayer",
        body: `${myProfiles[0]?.name ?? "একজন খেলোয়াড়"} তোমাকে বন্ধু যোগ করতে চায়`,
        inviteId: null,
      });
      return { status: "pending" as const };
    },
  }),

  respondFriendRequest: defineAction({
    description: "Accepts or declines an incoming friend request.",
    request: z.object({
      clientKey,
      publicId: z.string().min(4).max(20),
      accept: z.boolean(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.friendships)
        .where(
          and(
            eq(schema.friendships.requesterKey, target.identityKey),
            eq(schema.friendships.addresseeKey, me),
            eq(schema.friendships.status, "pending"),
          ),
        )
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("এই অনুরোধটা আর নেই");
      if (args.accept) {
        await db
          .update(schema.friendships)
          .set({ status: "accepted", updatedAt: new Date() })
          .where(eq(schema.friendships.id, row.id));
      } else {
        await db.delete(schema.friendships).where(eq(schema.friendships.id, row.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  removeFriend: defineAction({
    description: "Removes a friend, or cancels a pending friend request in either direction.",
    request: z.object({ clientKey, publicId: z.string().min(4).max(20) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.friendships)
        .where(
          or(
            and(
              eq(schema.friendships.requesterKey, me),
              eq(schema.friendships.addresseeKey, target.identityKey),
            ),
            and(
              eq(schema.friendships.requesterKey, target.identityKey),
              eq(schema.friendships.addresseeKey, me),
            ),
          ),
        );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  inviteFriend: defineAction({
    description:
      "Invites an accepted friend into a room the caller is in. The friend gets a join prompt and enters without typing any room code.",
    request: z.object({
      clientKey,
      publicId: z.string().min(4).max(20),
      code: codeInput,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      const relations = await relationsFor(ctx, me, [target.identityKey]);
      if (relations.get(target.identityKey) !== "friend")
        throw new Error("শুধু বন্ধুকেই খেলায় ডাকা যাবে — আগে বন্ধু যোগ করো");
      const { row, state } = await loadRoom(ctx, args.code);
      if (!state.players.some((p) => p.key === me && !p.left))
        throw new Error("তুমি এই রুমে নেই — আগে রুমে ঢোকো");
      if (state.tournament)
        throw new Error("টুর্নামেন্ট ম্যাচে বন্ধু ডাকা যাবে না");
      if (state.removedKeys.includes(target.identityKey))
        throw new Error(`${target.name}-কে এই রুম থেকে সরিয়ে দেওয়া হয়েছে`);
      if (state.players.some((p) => p.key === target.identityKey))
        throw new Error(`${target.name} ইতিমধ্যে এই রুমেই আছে`);
      // Mid-game invites land as spectator (the banner says so); a full
      // lobby has no seat to offer, so refuse instead of silently
      // seating the friend as a spectator.
      if (state.phase !== "playing" && state.players.length >= state.settings.maxPlayers)
        throw new Error("রুম ভরে গেছে — সিট খালি হলে আবার ডাকো");
      const db = ctx.db<typeof schema>();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      const existing = await db
        .select()
        .from(schema.gameInvites)
        .where(
          and(
            eq(schema.gameInvites.fromKey, me),
            eq(schema.gameInvites.toKey, target.identityKey),
            eq(schema.gameInvites.roomCode, row.code),
            eq(schema.gameInvites.status, "pending"),
          ),
        )
        .limit(1);
      let inviteId: number | null = null;
      if (existing[0]) {
        inviteId = existing[0].id;
        await db
          .update(schema.gameInvites)
          .set({ expiresAt })
          .where(eq(schema.gameInvites.id, existing[0].id));
      } else {
        const inserted = await db
          .insert(schema.gameInvites)
          .values({
            fromKey: me,
            toKey: target.identityKey,
            roomCode: row.code,
            status: "pending",
            expiresAt,
          })
          .returning();
        inviteId = inserted[0]?.id ?? null;
      }
      ctx.invalidateQueries();
      // Phone notification even with the game closed; tapping it joins.
      const myProfiles = await db
        .select()
        .from(schema.playerProfiles)
        .where(eq(schema.playerProfiles.identityKey, me))
        .limit(1);
      const myName = myProfiles[0]?.name ?? "বন্ধু";
      await sendPushToUser(ctx, target.identityKey, {
        title: "UNO Multiplayer",
        body: `${myName} তোমাকে খেলায় ডাকছে — চাপ দিলেই রুমে ঢুকে যাবে`,
        inviteId,
      });
      return { ok: true };
    },
  }),

  respondInvite: defineAction({
    description:
      "Accepts a friend's game invite (joining their room directly, no code needed) or declines it.",
    request: z.object({
      clientKey,
      inviteId: z.number().int().positive(),
      accept: z.boolean(),
      name: nameInput,
      avatar: avatarInput,
      avatarKey: avatarKeyInput,
    }),
    response: z.object({
      code: z.string().nullable(),
      room: roomViewSchema.nullable(),
    }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.gameInvites)
        .where(
          and(
            eq(schema.gameInvites.id, args.inviteId),
            eq(schema.gameInvites.toKey, me),
            eq(schema.gameInvites.status, "pending"),
          ),
        )
        .limit(1);
      const inv = rows[0];
      if (!inv) throw new Error("এই আমন্ত্রণটা আর নেই");
      if (inv.expiresAt.getTime() < Date.now()) {
        await db.delete(schema.gameInvites).where(eq(schema.gameInvites.id, inv.id));
        throw new Error("আমন্ত্রণের সময় শেষ — বন্ধুকে আবার ডাকতে বলো");
      }
      if (!args.accept) {
        await db
          .update(schema.gameInvites)
          .set({ status: "declined" })
          .where(eq(schema.gameInvites.id, inv.id));
        ctx.invalidateQueries();
        return { code: null, room: null };
      }
      // A lobby that filled up after the invite was sent has no seat:
      // refuse (invite stays pending) instead of silently seating the
      // friend as a spectator in a game that has not started.
      {
        const { state } = await loadRoom(ctx, inv.roomCode);
        if (
          state.phase !== "playing" &&
          state.players.length >= state.settings.maxPlayers &&
          !state.players.some((p) => p.key === me)
        )
          throw new Error("রুম ভরে গেছে — সিট খালি হলে আবার চেষ্টা করো");
      }
      // Join first, mark accepted after: marking first consumed the
      // invite even when the join then failed (room gone/full), leaving
      // the friend with an error and no invite to retry.
      const joined = await joinRoomInternal(
        ctx,
        me,
        inv.roomCode,
        args.name,
        args.avatar,
        args.avatarKey,
        false,
      );
      await db
        .update(schema.gameInvites)
        .set({ status: "accepted" })
        .where(eq(schema.gameInvites.id, inv.id));
      ctx.invalidateQueries();
      return joined;
    },
  }),

  // ---------------------------------------------------------- private chat
  // 1-to-1 chat between accepted friends only. The client addresses a
  // friend by publicId; identity keys never leave the server.

  getPrivateChats: defineAction({
    description:
      "Lists private-chat threads with accepted friends: last message and unread count per friend, so the friends list can show chat badges.",
    request: z.object({ clientKey }),
    response: z.object({
      threads: z.array(
        z.object({
          publicId: z.string(),
          lastText: z.string().nullable(),
          lastAt: z.number().nullable(),
          unread: z.number(),
        }),
      ),
      totalUnread: z.number(),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.privateMessages)
        .where(
          or(
            eq(schema.privateMessages.fromKey, me),
            eq(schema.privateMessages.toKey, me),
          ),
        )
        .orderBy(desc(schema.privateMessages.id))
        .limit(500);
      // Unread badges must not depend on the 500-row window above: an
      // older unread message fell out of it and the badge silently
      // vanished. Count unread separately (it stays small by nature).
      const unreadRows = await db
        .select()
        .from(schema.privateMessages)
        .where(
          and(
            eq(schema.privateMessages.toKey, me),
            sql`${schema.privateMessages.readAt} IS NULL`,
          ),
        )
        .orderBy(desc(schema.privateMessages.id))
        .limit(2000);
      const otherKeys = [
        ...new Set([
          ...rows.map((r) => (r.fromKey === me ? r.toKey : r.fromKey)),
          ...unreadRows.map((r) => r.fromKey),
        ]),
      ];
      const profiles = otherKeys.length
        ? await db
            .select()
            .from(schema.playerProfiles)
            .where(inArray(schema.playerProfiles.identityKey, otherKeys))
        : [];
      const publicIdByKey = new Map(
        profiles.map((pr) => [pr.identityKey, pr.publicId]),
      );
      const byOther = new Map<
        string,
        { publicId: string; lastText: string; lastAt: number; unread: number }
      >();
      for (const r of rows) {
        const other = r.fromKey === me ? r.toKey : r.fromKey;
        const publicId = publicIdByKey.get(other);
        if (!publicId) continue;
        let thread = byOther.get(other);
        if (!thread) {
          thread = {
            publicId,
            lastText: r.text,
            lastAt: r.createdAt.getTime(),
            unread: 0,
          };
          byOther.set(other, thread);
        }
      }
      for (const r of unreadRows) {
        const publicId = publicIdByKey.get(r.fromKey);
        if (!publicId) continue;
        let thread = byOther.get(r.fromKey);
        if (!thread) {
          thread = {
            publicId,
            lastText: r.text,
            lastAt: r.createdAt.getTime(),
            unread: 0,
          };
          byOther.set(r.fromKey, thread);
        }
        thread.unread += 1;
      }
      const threads = [...byOther.values()].sort((a, b) => b.lastAt - a.lastAt);
      return {
        threads,
        totalUnread: threads.reduce((sum, t) => sum + t.unread, 0),
      };
    },
  }),

  getPrivateChat: defineAction({
    description:
      "Returns the private message history with one accepted friend (latest 80) and marks their messages as read.",
    request: z.object({
      clientKey,
      publicId: z.string().min(4).max(20),
    }),
    response: z.object({
      friend: friendPersonSchema,
      messages: z.array(
        z.object({
          id: z.number(),
          text: z.string(),
          mine: z.boolean(),
          at: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      const relations = await relationsFor(ctx, me, [target.identityKey]);
      if (relations.get(target.identityKey) !== "friend")
        throw new Error("শুধু বন্ধুর সাথেই private chat করা যাবে — আগে বন্ধু যোগ করো");
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.privateMessages)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(schema.privateMessages.fromKey, target.identityKey),
            eq(schema.privateMessages.toKey, me),
          ),
        );
      const rows = await db
        .select()
        .from(schema.privateMessages)
        .where(
          or(
            and(
              eq(schema.privateMessages.fromKey, me),
              eq(schema.privateMessages.toKey, target.identityKey),
            ),
            and(
              eq(schema.privateMessages.fromKey, target.identityKey),
              eq(schema.privateMessages.toKey, me),
            ),
          ),
        )
        .orderBy(desc(schema.privateMessages.id))
        .limit(80);
      const [friend] = await friendPeople(ctx, [target]);
      if (!friend) throw new Error("এই খেলোয়াড়কে পাওয়া গেল না");
      ctx.invalidateQueries();
      return {
        friend,
        messages: rows
          .reverse()
          .map((r) => ({
            id: r.id,
            text: r.text,
            mine: r.fromKey === me,
            at: r.createdAt.getTime(),
          })),
      };
    },
  }),

  sendPrivateChat: defineAction({
    description:
      "Sends a private message to an accepted friend. If the friend is offline, a phone notification carries the message.",
    request: z.object({
      clientKey,
      publicId: z.string().min(4).max(20),
      text: z.string().trim().min(1).max(500),
    }),
    response: z.object({
      message: z.object({
        id: z.number(),
        text: z.string(),
        mine: z.boolean(),
        at: z.number(),
      }),
    }),
    async handler(ctx, args) {
      await requireAccount(ctx, args.clientKey);
      const me = identityKey(ctx, args.clientKey);
      const target = await profileByPublicId(ctx, args.publicId);
      const relations = await relationsFor(ctx, me, [target.identityKey]);
      if (relations.get(target.identityKey) !== "friend")
        throw new Error("শুধু বন্ধুকেই private message পাঠানো যাবে — আগে বন্ধু যোগ করো");
      const db = ctx.db<typeof schema>();
      const last = await db
        .select({ createdAt: schema.privateMessages.createdAt })
        .from(schema.privateMessages)
        .where(eq(schema.privateMessages.fromKey, me))
        .orderBy(desc(schema.privateMessages.id))
        .limit(1);
      if (last[0] && Date.now() - last[0].createdAt.getTime() < 300)
        throw new Error("একটু ধীরে — পরেরটা এক সেকেন্ড পরে পাঠাও");
      const inserted = await db
        .insert(schema.privateMessages)
        .values({ fromKey: me, toKey: target.identityKey, text: args.text })
        .returning();
      const row = inserted[0];
      if (!row) throw new Error("মেসেজ পাঠানো গেল না, আবার চেষ্টা করো");
      ctx.invalidateQueries();
      // Closed-app notification only when the friend is actually away —
      // no push spam while they are looking at the game.
      if (Date.now() - target.lastSeenAt.getTime() > 60_000) {
        const myProfiles = await db
          .select()
          .from(schema.playerProfiles)
          .where(eq(schema.playerProfiles.identityKey, me))
          .limit(1);
        const myName = myProfiles[0]?.name ?? "বন্ধু";
        await sendPushToUser(ctx, target.identityKey, {
          title: `💬 ${myName}`,
          body: args.text.slice(0, 120),
          inviteId: null,
        });
      }
      return {
        message: {
          id: row.id,
          text: row.text,
          mine: true,
          at: row.createdAt.getTime(),
        },
      };
    },
  }),

  // ---------------------------------------------------------- XP store
  getStore: defineAction({
    description:
      "Returns the XP store: spendable XP balance (auto-granted for games/wins since last visit, easier earning), owned/equipped items, tickets, daily claim state.",
    request: z.object({ clientKey }),
    response: z.object({
      balance: z.number(),
      owned: z.array(z.string()),
      equipped: z.record(z.string(), z.string()),
      tickets: z.number(),
      dailyClaimed: z.boolean(),
      dailyStreak: z.number(),
      dailyNextStreak: z.number(),
      doubleActive: z.boolean(),
      granted: z.number(),
      coins: z.number(),
      seasonXp: z.number(),
      claimedTiers: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const w = await loadWallet(ctx, me);
      return walletView(w);
    },
  }),

  // Store V2 (user-supplied Uno_Store_V2_Preview): the whole V2 store
  // state (gems, wishlist, season, custom designs, gifts, draft) is kept
  // per player in server_config; coins/XP/tickets/seasonXp and the mapped
  // owned/equipped subset sync into the game wallet so Vault + gameplay
  // cosmetics keep working from the same ownership.
  getStoreV2: defineAction({
    description: "Returns the saved Store V2 state for this player plus the game wallet (coins, XP, tickets, owned, equipped) to seed/merge it.",
    request: z.object({ clientKey }),
    response: z.object({
      state: z.string().nullable(),
      coins: z.number(),
      balance: z.number(),
      tickets: z.number(),
      seasonXp: z.number(),
      owned: z.array(z.string()),
      equipped: z.record(z.string(), z.string()),
      dailyClaimed: z.boolean(),
      dailyStreak: z.number(),
      dailyNextStreak: z.number(),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const w = await loadWallet(ctx, me);
      const db = ctx.db<typeof schema>();
      const row = (
        await db
          .select()
          .from(schema.serverConfig)
          .where(eq(schema.serverConfig.key, `store-v2:${me}`))
          .limit(1)
      )[0];
      // FREEALLCODE redeem করা থাকলে সব balance unlimited: প্রতিবার
      // load-এ সর্বোচ্চ মানে ভরে যায়, খরচ করলেও কমে না।
      const unlimited = w.redeemed.includes("v2:freeallcode");
      const MAX = 999999999;
      return {
        state: row?.value ?? null,
        coins: unlimited ? MAX : w.coins,
        balance: unlimited ? MAX : w.balance,
        tickets: unlimited ? MAX : w.tickets,
        seasonXp: unlimited ? MAX : w.seasonXp,
        owned: w.owned,
        equipped: w.equipped,
        dailyClaimed: dailyRewardState(w).claimedToday,
        dailyStreak: w.dailyStreak,
        dailyNextStreak: dailyRewardState(w).nextStreak,
      };
    },
  }),

  saveStoreV2: defineAction({
    description: "Saves the Store V2 state for this player and syncs coins/XP/tickets/season XP plus mapped owned/equipped items into the game wallet.",
    request: z.object({
      clientKey,
      state: z.string().max(400000),
      coins: z.number().int().min(0).max(999999999),
      xp: z.number().int().min(0).max(999999999),
      tickets: z.number().int().min(0).max(999999999),
      seasonXp: z.number().int().min(0).max(999999999),
      owned: z.array(z.string().max(60)).max(500),
      equipped: z.record(z.string().max(40), z.string().max(60)),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      // Identity comes from the verified viewer when present
      // (identityKey); clientKey is only the guest fallback, same as
      // every other store action. Balances/ownership are NOT trusted
      // blindly: increases over the previously saved state are capped
      // at the largest legitimate in-store reward per save (redeem
      // +10,000 XP / +1,000 coins / +10 tickets, wheel/mystery/season
      // smaller), new owned items per save are capped, and equipped
      // items must actually be owned.
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const key = `store-v2:${me}`;
      const w = await loadWallet(ctx, me);
      const prevRow = (
        await db
          .select()
          .from(schema.serverConfig)
          .where(eq(schema.serverConfig.key, key))
          .limit(1)
      )[0];
      let prev: { coins?: number; xp?: number; tickets?: number; gems?: number } | null = null;
      try { prev = prevRow ? JSON.parse(prevRow.value) : null; } catch { prev = null; }
      const first = !prev;
      // FREEALLCODE থাকলে cap নেই — balance unlimited
      const unlimited = w.redeemed.includes("v2:freeallcode");
      const MAX = 999999999;
      const capCoins = unlimited ? MAX : first ? w.coins + 33000 : (prev?.coins ?? w.coins) + 11000;
      const capXp = unlimited ? MAX : first ? w.balance + 12000 : (prev?.xp ?? w.balance) + 11000;
      const capTickets = unlimited ? MAX : first ? w.tickets + 35 : (prev?.tickets ?? w.tickets) + 15;
      const coins = Math.min(args.coins, capCoins);
      const xp = Math.min(args.xp, capXp);
      const tickets = Math.min(args.tickets, capTickets);
      // Clamp the balances inside the saved blob to the same caps so a
      // tampered blob cannot resurrect minted currency on next load.
      let state = args.state;
      try {
        const parsed = JSON.parse(state) as Record<string, unknown>;
        parsed.coins = coins;
        parsed.xp = xp;
        parsed.tickets = tickets;
        const prevGems = typeof prev?.gems === "number" ? prev.gems : 500;
        parsed.gems = Math.min(
          typeof parsed.gems === "number" ? parsed.gems : 0,
          unlimited ? MAX : first ? 1500 : prevGems + 1000
        );
        if (unlimited) parsed.seasonXp = MAX;
        state = JSON.stringify(parsed);
      } catch { /* keep raw state */ }
      await db
        .insert(schema.serverConfig)
        .values({ key, value: state })
        .onConflictDoUpdate({ target: schema.serverConfig.key, set: { value: state } });
      w.coins = coins;
      w.balance = xp;
      w.tickets = tickets;
      w.seasonXp = unlimited
        ? MAX
        : Math.max(w.seasonXp, Math.min(args.seasonXp, w.seasonXp + 5000));
      const valid = new Set(STORE_ITEMS.map((i) => i.id));
      const already = new Set(w.owned);
      // Equipped items the client owns always land in the wallet first:
      // the 4-per-save cap must never starve the item the player just
      // bought and equipped (it silently kept the old skin in gameplay).
      const equippedIds = Object.values(args.equipped).filter(
        (id) => id && valid.has(id) && args.owned.includes(id) && !already.has(id)
      );
      const rest = [...new Set(args.owned.filter((id) => valid.has(id) && !already.has(id) && !equippedIds.includes(id)))].slice(0, 4);
      const additions = [...new Set([...equippedIds, ...rest])];
      w.owned = [...w.owned, ...additions];
      const ownedNow = new Set(w.owned);
      for (const [slot, itemId] of Object.entries(args.equipped)) {
        if (itemId && valid.has(itemId) && ownedNow.has(itemId)) w.equipped[slot] = itemId;
        // Empty slot NEVER deletes: Store V2 has no unequip button, so
        // an empty value is a stale state (equipped via Vault/old
        // store, V2 blob never saw it) — deleting here wiped the
        // player's chosen profile background on any later V2 save
        // (buy/claim/spin), leaving the profile on the black theme.
        // Unequip happens only through equipStoreItem (Vault toggle).
      }
      await saveWallet(ctx, w);
      return { ok: true };
    },
  }),

  redeemStoreV2Code: defineAction({
    description: "Validates a Store V2 gift/redeem code server-side (codes never ship in the client) and marks it redeemed once per player.",
    request: z.object({ clientKey, code: z.string().min(1).max(40) }),
    response: z.object({
      ok: z.boolean(),
      already: z.boolean(),
      coins: z.number(),
      xp: z.number(),
      tickets: z.number(),
      unlimited: z.boolean(),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const code = args.code.trim().toLowerCase();
      // ৫০টা redeem code, প্রতিটা প্রতি খেলোয়াড় একবারই (server-এই থাকে)
      const REDEEM_CODES: Record<string, { coins: number; xp: number; tickets: number }> = {
        "token10k": { coins: 10000, xp: 0, tickets: 0 },
        "xp10k": { coins: 0, xp: 10000, tickets: 0 },
        "ticket10": { coins: 0, xp: 0, tickets: 10 },
        "gold5000": { coins: 5000, xp: 0, tickets: 0 },
        "coin5000": { coins: 5000, xp: 0, tickets: 0 },
        "token5000": { coins: 5000, xp: 0, tickets: 0 },
        "rich5000": { coins: 5000, xp: 0, tickets: 0 },
        "bonus5000": { coins: 5000, xp: 0, tickets: 0 },
        "xp5000": { coins: 0, xp: 5000, tickets: 0 },
        "level5000": { coins: 0, xp: 5000, tickets: 0 },
        "star5000": { coins: 0, xp: 5000, tickets: 0 },
        "proxp5000": { coins: 0, xp: 5000, tickets: 0 },
        "mega5000": { coins: 0, xp: 5000, tickets: 0 },
        "tour5": { coins: 1000, xp: 0, tickets: 5 },
        "cup5": { coins: 1000, xp: 0, tickets: 5 },
        "arena5": { coins: 1000, xp: 0, tickets: 5 },
        "champ5": { coins: 1000, xp: 0, tickets: 5 },
        "league5": { coins: 1000, xp: 0, tickets: 5 },
        "fire2000": { coins: 2000, xp: 500, tickets: 0 },
        "ice2000": { coins: 2000, xp: 500, tickets: 0 },
        "neon2000": { coins: 2000, xp: 500, tickets: 0 },
        "galaxy2000": { coins: 2000, xp: 500, tickets: 0 },
        "dragon2000": { coins: 2000, xp: 500, tickets: 0 },
        "royal2000": { coins: 2000, xp: 500, tickets: 0 },
        "cyber2000": { coins: 2000, xp: 500, tickets: 0 },
        "anime2000": { coins: 2000, xp: 500, tickets: 0 },
        "matrix2000": { coins: 2000, xp: 500, tickets: 0 },
        "sakura2000": { coins: 2000, xp: 500, tickets: 0 },
        "win1000": { coins: 500, xp: 1000, tickets: 0 },
        "king1000": { coins: 500, xp: 1000, tickets: 0 },
        "ace1000": { coins: 500, xp: 1000, tickets: 0 },
        "hero1000": { coins: 500, xp: 1000, tickets: 0 },
        "boss1000": { coins: 500, xp: 1000, tickets: 0 },
        "luck1000": { coins: 500, xp: 1000, tickets: 0 },
        "fast1000": { coins: 500, xp: 1000, tickets: 0 },
        "cool1000": { coins: 500, xp: 1000, tickets: 0 },
        "top1000": { coins: 500, xp: 1000, tickets: 0 },
        "vip1000": { coins: 500, xp: 1000, tickets: 0 },
        "play501": { coins: 500, xp: 200, tickets: 1 },
        "fun502": { coins: 500, xp: 200, tickets: 1 },
        "joy503": { coins: 500, xp: 200, tickets: 1 },
        "card504": { coins: 500, xp: 200, tickets: 1 },
        "deck505": { coins: 500, xp: 200, tickets: 1 },
        "hand506": { coins: 500, xp: 200, tickets: 1 },
        "turn507": { coins: 500, xp: 200, tickets: 1 },
        "skip508": { coins: 500, xp: 200, tickets: 1 },
        "draw509": { coins: 500, xp: 200, tickets: 1 },
        "wild510": { coins: 500, xp: 200, tickets: 1 },
        "plus511": { coins: 500, xp: 200, tickets: 1 },
        "zero512": { coins: 500, xp: 200, tickets: 1 },
      };
      const legacy = code === "mygift" || code === "141162";
      // FREEALLCODE: সব balance unlimited হয়ে যায় (একবার redeem,
      // তারপর getStoreV2/saveStoreV2 প্রতিবার সর্বোচ্চ মানে ভরে দেয়)
      const freeAll = code === "freeallcode";
      const MAX = 999999999;
      const reward = freeAll
        ? { coins: MAX, xp: MAX, tickets: MAX }
        : legacy
          ? { coins: 1000, xp: 10000, tickets: 10 }
          : REDEEM_CODES[code];
      if (!reward)
        return { ok: false, already: false, coins: 0, xp: 0, tickets: 0, unlimited: false };
      const flag = legacy ? "v2-gift" : `v2:${code}`;
      const w = await loadWallet(ctx, me);
      if (w.redeemed.includes(flag))
        return { ok: false, already: true, coins: 0, xp: 0, tickets: 0, unlimited: freeAll };
      w.redeemed = [...w.redeemed, flag];
      if (freeAll) {
        w.coins = MAX;
        w.balance = MAX;
        w.tickets = MAX;
        w.seasonXp = MAX;
      }
      await saveWallet(ctx, w);
      return { ok: true, already: false, ...reward, unlimited: freeAll };
    },
  }),

  claimDailyXp: defineAction({
    description:
      "Claims today's daily login reward from the Store page 7-day streak calendar (XP + coins, tickets on Day 5/7; season pass doubles XP+coins, double XP doubles XP).",
    request: z.object({ clientKey }),
    response: z.object({
      balance: z.number(),
      claimed: z.number(),
      claimedCoins: z.number(),
      claimedTickets: z.number(),
      coins: z.number(),
      tickets: z.number(),
      streak: z.number(),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const w = await loadWallet(ctx, me);
      const state = dailyRewardState(w);
      if (state.claimedToday)
        throw new Error("আজকের daily reward নেওয়া হয়ে গেছে, কাল আবার পাবে");
      let xp = state.reward.xp;
      let coins = state.reward.coins;
      const tickets = state.reward.tickets;
      if (w.owned.includes("season-pass")) {
        xp *= 2;
        coins *= 2;
      }
      if (w.doubleUntil && w.doubleUntil.getTime() > Date.now()) xp *= 2;
      w.balance += xp;
      w.coins += coins;
      w.tickets += tickets;
      w.seasonXp += 20;
      w.dailyStreak = state.nextStreak;
      w.dailyClaimDay = state.today;
      await saveWallet(ctx, w);
      return {
        balance: w.balance,
        claimed: xp,
        claimedCoins: coins,
        claimedTickets: tickets,
        coins: w.coins,
        tickets: w.tickets,
        streak: w.dailyStreak,
      };
    },
  }),

  buyStoreItem: defineAction({
    description:
      "Buys a store item with XP. Lucky draw and mystery box grant a random reward; double XP activates 24h; tournament ticket adds a ticket.",
    request: z.object({ clientKey, itemId: z.string().min(1).max(40), qty: z.number().int().min(1).max(10).optional() }),
    response: z.object({
      balance: z.number(),
      owned: z.array(z.string()),
      tickets: z.number(),
      reward: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const found = STORE_ITEMS.find((i) => i.id === args.itemId);
      if (!found) throw new Error("এই item store-এ নেই");
      const item = { ...found };
      const w = await loadWallet(ctx, me);
      if (item.kind === "own" && w.owned.includes(item.id))
        throw new Error("এটা আগেই কেনা আছে");
      const packPrices: Record<string, Record<number, number>> = {
        "tournament-ticket": { 1: 200, 3: 500, 5: 750, 10: 1300 },
        "double-xp": { 1: 250, 2: 450, 3: 1000, 4: 2500 },
      };
      const packQty = args.qty ?? 1;
      const packPrice = packPrices[item.id]?.[packQty];
      if (packPrice !== undefined) item.price = packPrice;
      const coinPrefixes = ["card-skin", "frame", "board", "win-fx", "name-color", "gif-pack", "title", "profile-bg", "pet", "anim-avatar", "room-deco", "plus4-fx", "vip", "custom-card"];
      const payCoins = item.id === "tournament-ticket" || item.id === "double-xp" || item.id === "mystery-box" || item.id === "season-pass" || coinPrefixes.some((p) => item.id.startsWith(p + "-"));
      if (payCoins) {
        if (w.coins < item.price)
          throw new Error(`কয়েন কম আছে — লাগবে ${item.price}, তোমার আছে ${w.coins}`);
        w.coins -= item.price;
      } else {
        if (w.balance < item.price)
          throw new Error(`XP কম আছে — লাগবে ${item.price}, তোমার আছে ${w.balance}`);
        w.balance -= item.price;
      }
      let reward: string | null = null;
      if (item.id === "double-xp") {
        const mins = [30, 60, 180, 1440][packQty - 1] ?? 30;
        w.doubleUntil = new Date(Date.now() + mins * 60 * 1000);
        reward = `Double XP চালু (${mins} মিনিট)`;
      } else if (item.id === "tournament-ticket") {
        w.tickets += packQty;
        reward = `Tournament ticket +${packQty} (মোট ${w.tickets})`;
      } else if (item.id === "lucky-draw") {
        const prizes = ["50 XP", "500 কয়েন", "100 XP", "1 টিকিট", "250 XP", "1000 কয়েন", "700 XP", "150 XP"];
        const idx = Math.floor(Math.random() * prizes.length);
        const label = prizes[idx] ?? "50 XP";
        if (label.endsWith("XP")) w.balance += parseInt(label, 10);
        else if (label.endsWith("কয়েন")) w.coins += parseInt(label, 10);
        else w.tickets += 1;
        reward = `Lucky draw-এ ${label} পেলে!`;
      } else if (item.id === "mystery-box") {
        const pool = STORE_ITEMS.filter(
          (i) => i.kind === "own" && !w.owned.includes(i.id),
        );
        if (pool.length) {
          const got = pool[Math.floor(Math.random() * pool.length)];
          if (got) {
            w.owned.push(got.id);
            reward = `Mystery box-এ পেলে: ${got.name}`;
          }
        } else {
          w.balance += 500;
          reward = "সব item কেনা আছে, তাই 500 XP ফেরত পেলে";
        }
      } else {
        w.owned.push(item.id);
        reward = `${item.name} কেনা হয়েছে`;
      }
      await saveWallet(ctx, w);
      return { balance: w.balance, owned: w.owned, tickets: w.tickets, reward };
    },
  }),

  equipStoreItem: defineAction({
    description: "Equips or unequips an owned store item in its slot.",
    request: z.object({ clientKey, itemId: z.string().min(1).max(40), setOnly: z.boolean().optional() }),
    response: z.object({ equipped: z.record(z.string(), z.string()) }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const item = STORE_ITEMS.find((i) => i.id === args.itemId);
      if (!item) throw new Error("এই item store-এ নেই");
      const w = await loadWallet(ctx, me);
      if (!w.owned.includes(item.id)) throw new Error("আগে item-টা কিনতে হবে");
      // setOnly: choose/select কখনো toggle হয়ে খুলে যাবে না —
      // stale equipped list দেখে select করলেই background খুলে যেত।
      if (!args.setOnly && w.equipped[item.slot] === item.id) delete w.equipped[item.slot];
      else w.equipped[item.slot] = item.id;
      await saveWallet(ctx, w);
      return { equipped: w.equipped };
    },
  }),

  shareXp: defineAction({
    description:
      "Shares XP with a friend by their player ID (publicId). Deducts from the sender and credits the friend, recorded in xp_transfers.",
    request: z.object({
      clientKey,
      toPublicId: z.string().min(3).max(30),
      amount: z.number().int().min(10).max(100000),
    }),
    response: z.object({ balance: z.number(), toName: z.string() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const db = ctx.db<typeof schema>();
      const target = (
        await db
          .select()
          .from(schema.playerProfiles)
          .where(eq(schema.playerProfiles.publicId, args.toPublicId.trim().toUpperCase()))
          .limit(1)
      )[0];
      if (!target) throw new Error("এই ID-র player পাওয়া যায়নি");
      if (target.identityKey === me) throw new Error("নিজেকে XP share করা যাবে না");
      const w = await loadWallet(ctx, me);
      if (w.balance < args.amount)
        throw new Error(`XP কম আছে — তোমার আছে ${w.balance}`);
      w.balance -= args.amount;
      await saveWallet(ctx, w);
      const tw = await loadWallet(ctx, target.identityKey);
      tw.balance += args.amount;
      await saveWallet(ctx, tw);
      await db.insert(schema.xpTransfers).values({
        fromKey: me,
        toKey: target.identityKey,
        amount: args.amount,
      });
      return { balance: w.balance, toName: target.name };
    },
  }),

  claimSeasonTier: defineAction({
    description: "Claims a season-pass tier reward (free coins or premium XP) once season XP reaches the tier.",
    request: z.object({ clientKey, tier: z.number().int().min(1).max(10), premium: z.boolean() }),
    response: z.object({ balance: z.number(), coins: z.number(), claimed: z.string() }),
    handler: async (ctx, args) => {
      const w = await loadWallet(ctx, identityKey(ctx, args.clientKey));
      if (w.seasonXp < args.tier * 100) throw new Error(`এই ধাপে ${args.tier * 100} season XP লাগবে, তোমার আছে ${w.seasonXp}`);
      if (args.premium && !w.owned.includes("season-pass")) throw new Error("Premium ধাপে Season pass লাগবে");
      const id = `tier:${args.premium ? "p" : "f"}${args.tier}`;
      if (w.redeemed.includes(id)) throw new Error("এই ধাপের পুরস্কার আগেই নিয়েছ");
      w.redeemed.push(id);
      if (args.premium) w.balance += args.tier * 50;
      else w.coins += args.tier * 100;
      await saveWallet(ctx, w);
      ctx.invalidateQueries();
      return { balance: w.balance, coins: w.coins, claimed: id };
    },
  }),

  redeemCode: defineAction({
    description:
      "Redeems a promo code for free XP. Each account can redeem a code only once.",
    request: z.object({ clientKey, code: z.string().min(3).max(30) }),
    response: z.object({ balance: z.number(), claimed: z.number() }),
    async handler(ctx, args) {
      const me = identityKey(ctx, args.clientKey);
      const code = args.code.trim();
      const REDEEM_CODES: Record<string, number> = { "141162": 10000 };
      const amount = REDEEM_CODES[code];
      if (!amount) throw new Error("এই code ঠিক নেই");
      const w = await loadWallet(ctx, me);
      if (w.redeemed.includes(code))
        throw new Error("এই code আগেই redeem করা হয়েছে — একবারই পাওয়া যায়");
      w.redeemed.push(code);
      w.balance += amount;
      await saveWallet(ctx, w);
      return { balance: w.balance, claimed: amount };
    },
  }),
} satisfies ActionsModule;
