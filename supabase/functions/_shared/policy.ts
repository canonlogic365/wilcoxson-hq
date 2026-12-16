/**
 * Rules shared by Edge Functions, the demo, and tests.
 * The SQL migration enforces the same numbers. Keep them together.
 */

export const INVITE_DAYS = 7;
export const INVITE_LIMIT_PER_HOUR = 5;
export const INVITE_WINDOW_SECONDS = 60 * 60;
export const RETENTION_DAYS = 90;
export const MONTHLY_CAP_USD = 10;
export const HQ_CALL_RESERVE_USD = 0.05;
export const HQ_LIMIT_PER_HOUR = 20;
export const HQ_WINDOW_SECONDS = 60 * 60;
export const SIGN_IN_LIMIT = 10;
export const SIGN_IN_WINDOW_SECONDS = 15 * 60;
export const GIF_LIMIT_PER_HOUR = 30;
export const GIF_WINDOW_SECONDS = 60 * 60;
export const MESSAGE_LIMIT_PER_MINUTE = 30;
export const DISPATCH_LIMIT_PER_MINUTE = 60;
export const SHOUT_MAX = 80;
export const MESSAGE_MAX = 2000;
export const HQ_PROFILE_ID = "00000000-0000-4000-a000-000000000001";

/** grok-4.3 standard rates, USD per token. https://docs.x.ai/developers/pricing */
export const PRICE_INPUT_PER_TOKEN = 1.25 / 1_000_000;
export const PRICE_CACHED_PER_TOKEN = 0.2 / 1_000_000;
export const PRICE_OUTPUT_PER_TOKEN = 2.5 / 1_000_000;
export const HQ_MODEL = "grok-4.3";

export const PALETTE = [
  "#e24b3b",
  "#1f6f68",
  "#2f6fed",
  "#e07a1f",
  "#8b4ad6",
  "#c43e78",
  "#4d7a22",
  "#0e8a8a",
  "#c89612",
] as const;

export const STICKER_IDS = [
  "porch",
  "taco",
  "heart",
  "coffee",
  "cake",
  "dog",
  "sun",
  "stars",
  "highfive",
  "balloon",
] as const;

export type StickerId = (typeof STICKER_IDS)[number];

export const REACTION_EMOJIS = ["❤️", "😂", "👍", "🎉", "😮", "🙏"] as const;

export type Role = "owner" | "member" | "hq";

export type InviteRecord = {
  expiresAt: string;
  usedAt: string | null;
};

export type AccountInput = {
  username: string;
  password: string;
  displayName?: string;
  recoveryEmail?: string;
};

export type Account =
  | {
      ok: true;
      username: string;
      password: string;
      displayName: string;
      recoveryEmail: string | null;
    }
  | { ok: false; reason: string };

export function inviteExpiresAt(now: Date): Date {
  return new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60 * 1000);
}

export function inviteUsable(
  invite: InviteRecord | null,
  now: Date,
): { ok: true } | { ok: false; reason: string } {
  if (!invite) return { ok: false, reason: "This invite link is not valid." };
  if (invite.usedAt) return { ok: false, reason: "This invite was already used." };
  if (new Date(invite.expiresAt).getTime() <= now.getTime()) {
    return { ok: false, reason: "This invite expired. Ask for a new one." };
  }
  return { ok: true };
}

export function retentionCutoff(now: Date): Date {
  return new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

/** True when the row is strictly older than 90 days. */
export function isPastRetention(createdAt: string, now: Date): boolean {
  return new Date(createdAt).getTime() < retentionCutoff(now).getTime();
}

export function monthStart(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}-01`;
}

export function costUsd(promptTokens: number, cachedTokens: number, completionTokens: number): number {
  const prompt = Math.max(0, promptTokens);
  const cached = Math.min(Math.max(0, cachedTokens), prompt);
  const fresh = prompt - cached;
  const output = Math.max(0, completionTokens);
  const cost =
    fresh * PRICE_INPUT_PER_TOKEN + cached * PRICE_CACHED_PER_TOKEN + output * PRICE_OUTPUT_PER_TOKEN;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function capBlocks(spentUsd: number, cap = MONTHLY_CAP_USD): boolean {
  return spentUsd >= cap;
}

/** Block a new call when the reserve would cross the cap, so one reply cannot blow past it. */
export function capAllowsCall(spentUsd: number, cap = MONTHLY_CAP_USD): boolean {
  return spentUsd < cap && spentUsd + HQ_CALL_RESERVE_USD <= cap;
}

export const HQ_PAUSE_MESSAGE =
  "I've hit the family's $10 helper budget for this month, so I'm sitting this one out. I'll be back when the month turns over. The owner can see usage in Settings.";

export function nextRate(
  hits: number,
  windowStartMs: number,
  nowMs: number,
  windowMs: number,
  max: number,
): { hits: number; allowed: boolean; windowStartMs: number } {
  const fresh = nowMs - windowStartMs >= windowMs;
  const nextHits = fresh ? 1 : hits + 1;
  return {
    hits: nextHits,
    allowed: nextHits <= max,
    windowStartMs: fresh ? nowMs : windowStartMs,
  };
}

export function canRemoveMember(
  actor: { id: string; role: string } | null,
  target: { id: string; role: string } | null,
): { ok: true } | { ok: false; reason: string } {
  if (!actor || (actor.role !== "owner" && actor.role !== "member")) {
    return { ok: false, reason: "Members only." };
  }
  if (!target) return { ok: false, reason: "That person is not a member." };
  if (actor.id === target.id) return { ok: false, reason: "Ask another adult to remove you." };
  if (target.role === "owner") return { ok: false, reason: "The owner cannot be removed." };
  if (target.role === "hq") return { ok: false, reason: "HQ stays." };
  if (target.role !== "member") return { ok: false, reason: "That person cannot be removed." };
  return { ok: true };
}

export function roleForNewHuman(ownerExists: boolean): "owner" | "member" {
  return ownerExists ? "member" : "owner";
}

export function validateUsername(raw: string): { ok: true; username: string } | { ok: false; reason: string } {
  const username = raw.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return { ok: false, reason: "Usernames are 3 to 20 letters, numbers, or underscores." };
  }
  if (username === "hq") return { ok: false, reason: "That name is reserved for HQ." };
  return { ok: true, username };
}

export function validatePassword(password: string): { ok: true } | { ok: false; reason: string } {
  if (password.length < 8 || password.length > 72) {
    return { ok: false, reason: "Passwords need 8 to 72 characters." };
  }
  return { ok: true };
}

export function validateRecoveryEmail(
  email: string,
): { ok: true; email: string | null } | { ok: false; reason: string } {
  const value = email.trim().toLowerCase();
  if (!value) return { ok: true, email: null };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { ok: false, reason: "That email does not look right." };
  }
  if (value.endsWith("@members.wilcoxson.hq")) {
    return { ok: false, reason: "Use a real inbox for password resets." };
  }
  return { ok: true, email: value };
}

export function defaultDisplayName(username: string): string {
  return username.replace(/(^|_)([a-z])/g, (_all, gap: string, letter: string) => {
    return (gap ? " " : "") + letter.toUpperCase();
  });
}

export function normalizeNewAccount(input: AccountInput): Account {
  const username = validateUsername(input.username);
  if (!username.ok) return username;
  const password = validatePassword(input.password);
  if (!password.ok) return password;
  const recovery = validateRecoveryEmail(input.recoveryEmail ?? "");
  if (!recovery.ok) return recovery;
  const display = (input.displayName ?? "").trim().replace(/\s+/g, " ");
  if (display.length > 40) return { ok: false, reason: "Names can be up to 40 characters." };
  return {
    ok: true,
    username: username.username,
    password: input.password,
    displayName: display || defaultDisplayName(username.username),
    recoveryEmail: recovery.email,
  };
}

export function syntheticEmail(username: string): string {
  return `${username}@members.wilcoxson.hq`;
}

export function validateBody(
  kind: string,
  body: string,
): { ok: true; body: string } | { ok: false; reason: string } {
  const text = body.replace(/\r\n/g, "\n");
  if (text.length > MESSAGE_MAX) return { ok: false, reason: "That message is too long." };
  if (kind === "shout") {
    const shout = text.trim();
    if (!shout) return { ok: false, reason: "A shout needs words." };
    if (shout.length > SHOUT_MAX) return { ok: false, reason: "Shouts are 80 characters or fewer." };
    return { ok: true, body: shout };
  }
  if (kind === "text" && !text.trim()) return { ok: false, reason: "Write a message first." };
  if (kind === "sticker" && !STICKER_IDS.includes(text.trim() as StickerId)) {
    return { ok: false, reason: "That sticker isn't on the porch." };
  }
  return { ok: true, body: kind === "sticker" ? text.trim() : text };
}

export function validateRoomName(name: string): { ok: true; name: string } | { ok: false; reason: string } {
  const clean = name.trim().replace(/\s+/g, " ");
  if (clean.length < 2 || clean.length > 40) {
    return { ok: false, reason: "Room names need 2 to 40 characters." };
  }
  return { ok: true, name: clean };
}

export function validateTaskTitle(title: string): { ok: true; title: string } | { ok: false; reason: string } {
  const clean = title.trim().replace(/\s+/g, " ");
  if (clean.length < 1 || clean.length > 120) {
    return { ok: false, reason: "Task titles need 1 to 120 characters." };
  }
  return { ok: true, title: clean };
}

export function mentionsHq(body: string): boolean {
  return /(^|[^a-z0-9_])@hq\b/i.test(body);
}

export const AWAY_MS = 8 * 60 * 60 * 1000;
export const HQ_NOT_IN_ROOM = "I'm not in this room. An adult can add me back from the room header.";
export const HQ_NOT_SET_UP = "I'm not hooked up yet. The owner still needs to add the xAI key in Supabase.";

export type HqIntent = "catchup" | "plan" | "reminder" | "joke" | "trivia" | "answer";

export function hqIntent(body: string): HqIntent {
  const text = body.toLowerCase();
  if (/what did i miss|what did we miss|catch me up|summarize/.test(text)) return "catchup";
  if (/\bremind\b/.test(text)) return "reminder";
  if (/\bplan\b|\bdinner\b|\btrip\b|\bschedule\b|\bitinerary\b/.test(text)) return "plan";
  if (/\bjoke\b/.test(text)) return "joke";
  if (/\btrivia\b/.test(text)) return "trivia";
  return "answer";
}

export function awayLongEnough(lastSeen: string | null | undefined, now: Date): boolean {
  if (!lastSeen) return false;
  const then = new Date(lastSeen).getTime();
  if (Number.isNaN(then)) return false;
  return now.getTime() - then >= AWAY_MS;
}

export function isAdult(profile: { role: string; isKid?: boolean; removedAt?: string | null } | null): boolean {
  if (!profile || profile.removedAt) return false;
  if (profile.isKid) return false;
  return profile.role === "owner" || profile.role === "member";
}

export function canToggleHq(
  actor: { id: string; role: string; isKid?: boolean; removedAt?: string | null } | null,
): { ok: true } | { ok: false; reason: string } {
  if (!isAdult(actor)) return { ok: false, reason: "Adults only." };
  return { ok: true };
}

export function canSetKidFlag(
  actor: { id: string; role: string; isKid?: boolean; removedAt?: string | null } | null,
  target: { id: string; role: string } | null,
): { ok: true } | { ok: false; reason: string } {
  if (!isAdult(actor)) return { ok: false, reason: "Adults only." };
  if (!target || target.role !== "member") return { ok: false, reason: "Only a member account can be marked as a kid." };
  if (actor!.id === target.id) return { ok: false, reason: "Ask another adult to set that." };
  return { ok: true };
}

/** Best-effort time from a family sentence. The model can also return an exact time. */
export function parseReminderDue(text: string, now: Date): Date | null {
  const lower = text.toLowerCase();
  const hours = lower.match(/\bin\s+(\d+)\s+hours?\b/);
  if (hours) return new Date(now.getTime() + Number(hours[1]) * 60 * 60 * 1000);
  const minutes = lower.match(/\bin\s+(\d+)\s+minutes?\b/);
  if (minutes) return new Date(now.getTime() + Number(minutes[1]) * 60 * 1000);
  const clock = lower.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  if (!clock) return null;
  let hour = Number(clock[1]);
  const minute = Number(clock[2] ?? "0");
  const mer = clock[3];
  if (mer === "pm" && hour < 12) hour += 12;
  if (mer === "am" && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  const due = new Date(now);
  if (/\btomorrow\b/.test(lower)) due.setUTCDate(due.getUTCDate() + 1);
  due.setUTCHours(hour, minute, 0, 0);
  if (due.getTime() <= now.getTime()) due.setUTCDate(due.getUTCDate() + 1);
  return due;
}

export function isAllowedGifUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (url.startsWith("demo:")) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    return /(^|\.)giphy\.com$/.test(parsed.hostname) || /(^|\.)tenor\.com$/.test(parsed.hostname);
  } catch {
    return false;
  }
}

export function isDisplayableMediaUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (url.startsWith("data:image/") || url.startsWith("data:audio/") || url.startsWith("blob:")) return true;
  if (url.startsWith("demo:")) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname;
    if (host.endsWith(".supabase.co") || host.endsWith(".supabase.in")) return true;
    return isAllowedGifUrl(url);
  } catch {
    return false;
  }
}

export function formatUsd(amount: number): string {
  const digits = amount > 0 && amount < 0.01 ? 4 : 2;
  return `$${amount.toFixed(digits)}`;
}

export function allowedRedirect(url: string): boolean {
  try {
    const parsed = new URL(url);
    const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (local && (parsed.protocol === "http:" || parsed.protocol === "https:")) return true;
    if (parsed.protocol !== "https:") return false;
    return parsed.hostname.endsWith(".github.io") && parsed.pathname.startsWith("/wilcoxson-hq");
  } catch {
    return false;
  }
}
