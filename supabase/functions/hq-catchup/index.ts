import { requireUser, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError } from "../_shared/http.ts";
import {
  AWAY_MS,
  HQ_CALL_RESERVE_USD,
  HQ_MODEL,
  HQ_NOT_SET_UP,
  HQ_PAUSE_MESSAGE,
  HQ_PROFILE_ID,
  MONTHLY_CAP_USD,
  awayLongEnough,
  costUsd,
  monthStart,
} from "../_shared/policy.ts";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const user = await requireUser(req);
    if (!user) return bad("Sign in first.", 401);
    const admin = service();
    const { data: profile } = await admin.from("profiles").select("id, last_seen_at, removed_at, role").eq("id", user.id).maybeSingle();
    if (!profile || profile.removed_at) return bad("Members only.", 403);

    const { data: open } = await admin
      .from("hq_catchups")
      .select("id, summary, created_at")
      .eq("user_id", user.id)
      .is("dismissed_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (open) return json({ catchup: open });

    if (!awayLongEnough(profile.last_seen_at, new Date())) return json({ catchup: null });

    const since = profile.last_seen_at as string;
    const apiKey = (Deno.env.get("XAI_API_KEY") ?? "").trim();
    if (!apiKey) {
      const summary = HQ_NOT_SET_UP;
      const saved = await admin.from("hq_catchups").insert({ user_id: user.id, summary, covers_since: since }).select("id, summary, created_at").single();
      return json({ catchup: saved.data });
    }

    const month = monthStart(new Date());
    const reserved = await admin.rpc("reserve_hq_call", {
      p_user: user.id,
      p_room: null,
      p_action: "catchup",
      p_month: month,
      p_reserve: HQ_CALL_RESERVE_USD,
      p_cap: MONTHLY_CAP_USD,
      p_model: HQ_MODEL,
    });
    if (reserved.error) return bad("HQ couldn't check the monthly budget.", 500);
    if (!reserved.data) {
      const saved = await admin.from("hq_catchups").insert({ user_id: user.id, summary: HQ_PAUSE_MESSAGE, covers_since: since }).select("id, summary, created_at").single();
      return json({ catchup: saved.data, paused: true });
    }

    try {
      const { data: seats } = await admin.from("room_members").select("room_id").eq("user_id", HQ_PROFILE_ID);
      const roomIds = (seats ?? []).map((row) => row.room_id as string);
      const { data: mine } = await admin.from("room_members").select("room_id").eq("user_id", user.id);
      const mineIds = new Set((mine ?? []).map((row) => row.room_id as string));
      const shared = roomIds.filter((id) => mineIds.has(id));
      const { data: messages } = shared.length
        ? await admin.from("messages").select("room_id, body, created_at, sender_id").in("room_id", shared).gt("created_at", since).order("created_at", { ascending: true }).limit(80)
        : { data: [] };
      const transcript = (messages ?? []).map((row) => row.body).join("\n").slice(0, 8000) || "(quiet while you were away)";
      const response = await fetch("https://api.x.ai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: HQ_MODEL,
          reasoning_effort: "none",
          temperature: 0.4,
          max_tokens: 280,
          messages: [
            { role: "system", content: "You are HQ. In under 80 words, warmly summarize what this person missed. Plain text, no JSON." },
            { role: "user", content: `They were away since ${since}. Messages:\n${transcript}` },
          ],
        }),
      });
      const payload = await response.json().catch(() => ({}));
      const summary = typeof payload.choices?.[0]?.message?.content === "string"
        ? payload.choices[0].message.content.trim().slice(0, 700)
        : "Welcome back. I couldn't read the porch just now.";
      const usage = payload.usage ?? {};
      await admin.from("hq_usage").update({
        prompt_tokens: Number(usage.prompt_tokens ?? 400),
        cached_tokens: Number(usage.prompt_tokens_details?.cached_tokens ?? 0),
        completion_tokens: Number(usage.completion_tokens ?? 80),
        cost_usd: costUsd(Number(usage.prompt_tokens ?? 400), Number(usage.prompt_tokens_details?.cached_tokens ?? 0), Number(usage.completion_tokens ?? 80)),
      }).eq("id", reserved.data);
      const saved = await admin.from("hq_catchups").insert({ user_id: user.id, summary, covers_since: since }).select("id, summary, created_at").single();
      return json({ catchup: saved.data, awayMs: AWAY_MS });
    } catch (error) {
      await admin.from("hq_usage").delete().eq("id", reserved.data);
      throw error;
    }
  } catch (error) {
    return bad(publicError(error), 400);
  }
});
