import webpush from "npm:web-push@3.6.7";
import { DISPATCH_LIMIT_PER_MINUTE } from "../_shared/policy.ts";
import { isServiceToken, limit, requireUser, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError } from "../_shared/http.ts";

const appBase = (Deno.env.get("PUBLIC_APP_URL") ?? "https://canonlogic365.github.io/wilcoxson-hq/").replace(/\/$/, "");

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const admin = service();
    if (!isServiceToken(req)) {
      const user = await requireUser(req);
      if (!user) return bad("Sign in first.", 401);
      const { data: profile } = await admin
        .from("profiles")
        .select("role, removed_at")
        .eq("id", user.id)
        .maybeSingle();
      if (!profile || profile.removed_at || (profile.role !== "owner" && profile.role !== "member")) {
        return bad("Members only.", 403);
      }
      const allowed = await limit(admin, `dispatch:${user.id}`, DISPATCH_LIMIT_PER_MINUTE, 60);
      if (!allowed) return json({ ok: true, skipped: true });
    }

    const publicKey = (Deno.env.get("VAPID_PUBLIC_KEY") ?? "").trim();
    const privateKey = (Deno.env.get("VAPID_PRIVATE_KEY") ?? "").trim();
    const subject = (Deno.env.get("VAPID_SUBJECT") ?? "mailto:family@wilcoxson.hq").trim();
    if (!publicKey || !privateKey) return json({ ok: false, error: "Push keys are not set." });
    webpush.setVapidDetails(subject, publicKey, privateKey);

    const { data: queued, error } = await admin
      .from("notification_queue")
      .select("id, message_id")
      .is("sent_at", null)
      .order("created_at", { ascending: true })
      .limit(30);
    if (error) return bad("Push queue could not be read.", 500);

    let sent = 0;
    for (const row of queued ?? []) {
      const delivered = await deliver(admin, row.message_id);
      await admin.from("notification_queue").update({ sent_at: new Date().toISOString() }).eq("id", row.id);
      sent += delivered;
    }
    return json({ ok: true, notifications: sent });
  } catch (error) {
    return bad(publicError(error), 400);
  }
});

async function deliver(admin: ReturnType<typeof service>, messageId: string): Promise<number> {
  const { data: message } = await admin
    .from("messages")
    .select("id, room_id, sender_id, body, kind")
    .eq("id", messageId)
    .maybeSingle();
  if (!message) return 0;

  const [{ data: room }, { data: sender }, { data: members }] = await Promise.all([
    admin.from("rooms").select("name").eq("id", message.room_id).maybeSingle(),
    admin.from("profiles").select("display_name").eq("id", message.sender_id).maybeSingle(),
    admin.from("room_members").select("user_id").eq("room_id", message.room_id),
  ]);
  const targets = (members ?? []).map((member) => member.user_id).filter((id) => id !== message.sender_id);
  if (!targets.length) return 0;
  const { data: subs } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth_key")
    .in("user_id", targets);
  if (!subs?.length) return 0;

  const payload = JSON.stringify({
    title: `${sender?.display_name ?? "Family"} in ${room?.name ?? "chat"}`,
    body: preview(message),
    url: `${appBase}/#/chat/${message.room_id}`,
  });

  let sent = 0;
  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_key } },
        payload,
      );
      sent += 1;
    } catch (error) {
      const status = typeof error === "object" && error && "statusCode" in error ? Number(error.statusCode) : 0;
      if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", sub.id);
    }
  }
  return sent;
}

function preview(message: { body: string; kind: string }): string {
  if (message.kind === "sticker") return "Sent a sticker";
  if (message.kind === "gif") return "Sent a GIF";
  if (message.kind === "photo") return "Sent a photo";
  if (message.kind === "voice") return "Sent a voice note";
  if (message.kind === "shout") return message.body.slice(0, 140);
  return message.body.replace(/\s+/g, " ").trim().slice(0, 140) || "New message";
}
