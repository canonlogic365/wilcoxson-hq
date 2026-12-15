import type { Message, Profile, Room } from "../store/types";

export function roomLabel(room: Room, profiles: Profile[], meId: string | undefined): string {
  if (room.kind === "dm" && room.dmKey) {
    const other = room.dmKey.split(":").find((id) => id !== meId);
    return profiles.find((profile) => profile.id === other)?.displayName ?? "Direct message";
  }
  return room.name;
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function formatDay(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const start = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diff = Math.round((start(today) - start(date)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function formatDue(dueOn: string | null): string {
  if (!dueOn) return "No date";
  const date = new Date(`${dueOn}T00:00:00`);
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function snippet(message: Pick<Message, "kind" | "body">): string {
  if (message.kind === "shout") return message.body;
  if (message.kind === "sticker") return "Sent a sticker";
  if (message.kind === "photo") return "Sent a photo";
  if (message.kind === "voice") return "Sent a voice note";
  if (message.kind === "gif") return "Sent a GIF";
  return message.body;
}

export function deviceKind(): "ios" | "android" | "silk" | "other" {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  if (/Silk/i.test(ua)) return "silk";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

export function inviteLink(token: string): string {
  const url = new URL(window.location.href);
  url.hash = `#/join/${token}`;
  return url.toString();
}

export function uid(): string {
  return crypto.randomUUID();
}
