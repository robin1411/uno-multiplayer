import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const rooms = sqliteTable("rooms", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  hostKey: text("host_key").notNull(),
  phase: text("phase").notNull(),
  isPublic: integer("is_public").notNull().default(0),
  state: text("state").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomId: integer("room_id").notNull(),
  senderKey: text("sender_key").notNull(),
  name: text("name").notNull(),
  avatar: text("avatar").notNull(),
  avatarKey: text("avatar_key"),
  text: text("text").notNull(),
  kind: text("kind").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const playerStats = sqliteTable("player_stats", {
  identityKey: text("identity_key").primaryKey(),
  name: text("name").notNull(),
  avatar: text("avatar").notNull(),
  avatarKey: text("avatar_key"),
  wins: integer("wins").notNull().default(0),
  games: integer("games").notNull().default(0),
  abandoned: integer("abandoned").notNull().default(0),
  points: integer("points").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const tournaments = sqliteTable("tournaments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  hostKey: text("host_key").notNull(),
  phase: text("phase").notNull(),
  state: text("state").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Friend system: a searchable player directory. publicId is the opaque
// handle other players see — identity keys never leave the server.
export const playerProfiles = sqliteTable("player_profiles", {
  identityKey: text("identity_key").primaryKey(),
  publicId: text("public_id").notNull().unique(),
  name: text("name").notNull(),
  avatar: text("avatar").notNull(),
  avatarKey: text("avatar_key"),
  // Client-reported slow connection (heartbeat): shown as a badge on
  // that player's photo at the table so others know why they are slow.
  netSlow: integer("net_slow").notNull().default(0),
  netAt: integer("net_at", { mode: "timestamp_ms" }),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One row per pair, whichever direction the request was sent.
// status: "pending" | "accepted".
export const friendships = sqliteTable("friendships", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  requesterKey: text("requester_key").notNull(),
  addresseeKey: text("addressee_key").notNull(),
  status: text("status").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// A friend invited into a room: accepting joins that room directly,
// no room code to type. status: "pending" | "accepted" | "declined".
export const gameInvites = sqliteTable("game_invites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fromKey: text("from_key").notNull(),
  toKey: text("to_key").notNull(),
  roomCode: text("room_code").notNull(),
  status: text("status").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

// Web Push subscriptions so a friend invite reaches the phone even when
// the game is fully closed (browser/PWA). One row per device endpoint.
export const pushSubscriptions = sqliteTable("push_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  identityKey: text("identity_key").notNull(),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// FCM registration tokens from the Android app. Web Push cannot reach
// a WebView APK (no PushManager there), so closed-app invite
// notifications on Android go through Firebase Cloud Messaging: the
// app hands its token to the page, the page saves it here, and the
// server sends via the FCM HTTP v1 API. One row per device token.
export const fcmTokens = sqliteTable("fcm_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  identityKey: text("identity_key").notNull(),
  token: text("token").notNull().unique(),
  platform: text("platform").notNull().default("android"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Small key/value store; holds the generated VAPID keypair for Web Push.
export const serverConfig = sqliteTable("server_config", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

// WebRTC signaling for realtime voice chat (offer/answer/ICE between seats).
export const voiceSignals = sqliteTable("voice_signals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomCode: text("room_code").notNull(),
  fromSeat: integer("from_seat").notNull(),
  toSeat: integer("to_seat").notNull(),
  kind: text("kind").notNull(),
  payload: text("payload").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Private 1-to-1 chat between accepted friends. Identity keys stay
// server-side; the client addresses friends by publicId only.
export const privateMessages = sqliteTable("private_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fromKey: text("from_key").notNull(),
  toKey: text("to_key").notNull(),
  text: text("text").notNull(),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Google (Gmail) account link: one Google account (by its stable
// `sub` claim — never the email, which can change) owns one game
// identity. Signing in on a new device returns that identityKey, so
// stats, friends, profile and photo follow the account across
// devices. The ID token itself is verified server-side and never
// stored; no password ever touches this server.
export const googleAccounts = sqliteTable("google_accounts", {
  googleSub: text("google_sub").primaryKey(),
  identityKey: text("identity_key").notNull().unique(),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  picture: text("picture"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Per-day results for the daily leaderboard. `day` is the Asia/Dhaka
// calendar date (YYYY-MM-DD) the round finished on.
export const dailyStats = sqliteTable(
  "daily_stats",
  {
    identityKey: text("identity_key").notNull(),
    day: text("day").notNull(),
    name: text("name").notNull(),
    avatar: text("avatar").notNull(),
    avatarKey: text("avatar_key"),
    wins: integer("wins").notNull().default(0),
    games: integer("games").notNull().default(0),
    points: integer("points").notNull().default(0),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.identityKey, t.day] })],
);
