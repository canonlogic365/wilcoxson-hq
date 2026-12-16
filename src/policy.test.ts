import { describe, expect, it } from "vitest";
import {
  HQ_PAUSE_MESSAGE,
  INVITE_DAYS,
  INVITE_LIMIT_PER_HOUR,
  MESSAGE_LIMIT_PER_MINUTE,
  MONTHLY_CAP_USD,
  RETENTION_DAYS,
  SHOUT_MAX,
  allowedRedirect,
  canRemoveMember,
  capAllowsCall,
  capBlocks,
  costUsd,
  inviteExpiresAt,
  inviteUsable,
  isAllowedGifUrl,
  isPastRetention,
  mentionsHq,
  awayLongEnough,
  canSetKidFlag,
  canToggleHq,
  hqIntent,
  monthStart,
  parseReminderDue,
  nextRate,
  normalizeNewAccount,
  retentionCutoff,
  roleForNewHuman,
  validateBody,
} from "../supabase/functions/_shared/policy";

const now = new Date("2026-12-15T12:00:00Z");

describe("invites", () => {
  it("expires after 7 days and is single use", () => {
    const expiresAt = inviteExpiresAt(now).toISOString();
    expect(new Date(expiresAt).getTime() - now.getTime()).toBe(INVITE_DAYS * 24 * 60 * 60 * 1000);
    expect(inviteUsable({ expiresAt, usedAt: null }, now).ok).toBe(true);
    expect(inviteUsable({ expiresAt, usedAt: now.toISOString() }, now)).toMatchObject({ ok: false });
    expect(inviteUsable({ expiresAt, usedAt: null }, new Date(expiresAt)).ok).toBe(false);
    expect(inviteUsable(null, now).ok).toBe(false);
  });

  it("rate limits a rolling hour", () => {
    const start = now.getTime();
    let hits = 0;
    let windowStart = start;
    for (let i = 0; i < INVITE_LIMIT_PER_HOUR; i += 1) {
      const next = nextRate(hits, windowStart, start + i, 60 * 60 * 1000, INVITE_LIMIT_PER_HOUR);
      expect(next.allowed).toBe(true);
      hits = next.hits;
      windowStart = next.windowStartMs;
    }
    expect(nextRate(hits, windowStart, start + 10, 60 * 60 * 1000, INVITE_LIMIT_PER_HOUR).allowed).toBe(false);
    expect(nextRate(hits, windowStart, start + 60 * 60 * 1000, 60 * 60 * 1000, INVITE_LIMIT_PER_HOUR).allowed).toBe(true);
  });
});

describe("owner protection", () => {
  const owner = { id: "owner", role: "owner" };
  const adult = { id: "adult", role: "member" };
  const other = { id: "other", role: "member" };
  it("lets an adult remove another member and nobody remove the owner", () => {
    expect(canRemoveMember(adult, other).ok).toBe(true);
    expect(canRemoveMember(owner, other).ok).toBe(true);
    expect(canRemoveMember(adult, owner).ok).toBe(false);
    expect(canRemoveMember(owner, owner).ok).toBe(false);
    expect(canRemoveMember(adult, adult).ok).toBe(false);
    expect(canRemoveMember(adult, { id: "hq", role: "hq" }).ok).toBe(false);
    expect(roleForNewHuman(false)).toBe("owner");
    expect(roleForNewHuman(true)).toBe("member");
  });
});

describe("HQ spend cap", () => {
  it("prices grok-4.3 and stops at $10", () => {
    expect(costUsd(1_000_000, 0, 0)).toBe(1.25);
    expect(costUsd(1_000_000, 1_000_000, 0)).toBe(0.2);
    expect(costUsd(0, 0, 1_000_000)).toBe(2.5);
    expect(capBlocks(MONTHLY_CAP_USD)).toBe(true);
    expect(capBlocks(9.99)).toBe(false);
    expect(capAllowsCall(9.94)).toBe(true);
    expect(capAllowsCall(9.96)).toBe(false);
    expect(capAllowsCall(10)).toBe(false);
    expect(monthStart(new Date("2026-12-15T23:30:00Z"))).toBe("2026-12-01");
    expect(HQ_PAUSE_MESSAGE).toMatch(/\$10/);
  });
});

describe("retention", () => {
  it("drops anything strictly older than 90 days", () => {
    const cutoff = retentionCutoff(now);
    expect(now.getTime() - cutoff.getTime()).toBe(RETENTION_DAYS * 24 * 60 * 60 * 1000);
    expect(isPastRetention(cutoff.toISOString(), now)).toBe(false);
    expect(isPastRetention(new Date(cutoff.getTime() - 1).toISOString(), now)).toBe(true);
    expect(isPastRetention(now.toISOString(), now)).toBe(false);
  });
});

describe("messages and accounts", () => {
  it("limits shouts and spots @HQ", () => {
    expect(validateBody("shout", "x".repeat(SHOUT_MAX)).ok).toBe(true);
    expect(validateBody("shout", "x".repeat(SHOUT_MAX + 1)).ok).toBe(false);
    expect(validateBody("sticker", "taco").ok).toBe(true);
    expect(validateBody("sticker", "nope").ok).toBe(false);
    expect(mentionsHq("hey @HQ what's for dinner")).toBe(true);
    expect(mentionsHq("shoutout")).toBe(false);
    expect(hqIntent("@HQ what did I miss")).toBe("catchup");
    expect(hqIntent("@HQ remind us in 2 hours to start the grill")).toBe("reminder");
    expect(hqIntent("@HQ plan Saturday dinner")).toBe("plan");
    expect(hqIntent("@HQ who won")).toBe("answer");
  });

  it("knows when someone has been away 8 hours and can read a reminder time", () => {
    expect(awayLongEnough(null, now)).toBe(false);
    expect(awayLongEnough(new Date(now.getTime() - 7 * 60 * 60 * 1000).toISOString(), now)).toBe(false);
    expect(awayLongEnough(new Date(now.getTime() - 8 * 60 * 60 * 1000).toISOString(), now)).toBe(true);
    const due = parseReminderDue("@HQ remind us in 2 hours", now);
    expect(due?.getTime()).toBe(now.getTime() + 2 * 60 * 60 * 1000);
  });

  it("lets adults manage HQ and kid flags, not kids or the owner", () => {
    const adult = { id: "a", role: "member", isKid: false };
    const kid = { id: "k", role: "member", isKid: true };
    const owner = { id: "o", role: "owner", isKid: false };
    expect(canToggleHq(adult).ok).toBe(true);
    expect(canToggleHq(kid).ok).toBe(false);
    expect(canSetKidFlag(adult, { id: "k2", role: "member" }).ok).toBe(true);
    expect(canSetKidFlag(adult, { id: "a", role: "member" }).ok).toBe(false);
    expect(canSetKidFlag(owner, { id: "o", role: "owner" }).ok).toBe(false);
    expect(canSetKidFlag(kid, { id: "k2", role: "member" }).ok).toBe(false);
    expect(MESSAGE_LIMIT_PER_MINUTE).toBe(30);
  });

  it("accepts a family account and rejects HQ as a username", () => {
    const ok = normalizeNewAccount({ username: "Aunt_June", password: "salad123", displayName: "June", recoveryEmail: "june@example.com" });
    expect(ok).toMatchObject({ ok: true, username: "aunt_june", recoveryEmail: "june@example.com" });
    expect(normalizeNewAccount({ username: "hq", password: "longenough" }).ok).toBe(false);
  });

  it("only allows picker GIF hosts and our own site for resets", () => {
    expect(isAllowedGifUrl("https://media.giphy.com/media/abc.gif")).toBe(true);
    expect(isAllowedGifUrl("https://media.tenor.com/abc.gif")).toBe(true);
    expect(isAllowedGifUrl("https://evil.example/giphy.com/x.gif")).toBe(false);
    expect(allowedRedirect("https://canonlogic365.github.io/wilcoxson-hq/")).toBe(true);
    expect(allowedRedirect("https://evil.example/wilcoxson-hq/")).toBe(false);
    expect(allowedRedirect("http://localhost:5173/")).toBe(true);
  });
});
