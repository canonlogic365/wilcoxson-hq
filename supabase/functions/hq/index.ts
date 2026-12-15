import { limit, requireUser, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError, readJson, str } from "../_shared/http.ts";
import {
  HQ_CALL_RESERVE_USD,
  HQ_LIMIT_PER_HOUR,
  HQ_MODEL,
  HQ_PAUSE_MESSAGE,
  HQ_PROFILE_ID,
  HQ_WINDOW_SECONDS,
  MONTHLY_CAP_USD,
  costUsd,
  monthStart,
  validateTaskTitle,
} from "../_shared/policy.ts";

const actions = new Set(["mention", "summarize", "tasks", "plan", "joke", "trivia", "ask"]);

type Proposal = { title: string; details: string; assignee: string; dueOn: string };
type Game = { type: "trivia"; prompt: string; answer: string } | null;

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const user = await requireUser(req);
    if (!user) return bad("Sign in first.", 401);
    const body = await readJson(req);
    const roomId = str(body.roomId);
    const action = str(body.action);
    const text = str(body.text).slice(0, 2000);
    if (!/^[0-9a-f-]{36}$/i.test(roomId)) return bad("Pick a room first.");
    if (!actions.has(action)) return bad("HQ didn't understand that request.");

    const admin = service();
    const { data: profile } = await admin
      .from("profiles")
      .select("id, username, display_name, role, removed_at")
      .eq("id", user.id)
      .maybeSingle();
    if (!profile || profile.removed_at || (profile.role !== "owner" && profile.role !== "member")) {
      return bad("Members only.", 403);
    }
    const { data: membership } = await admin
      .from("room_members")
      .select("last_read_at")
      .eq("room_id", roomId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!membership) return bad("You are not in that room.", 403);

    const allowed = await limit(admin, `hq:${user.id}`, HQ_LIMIT_PER_HOUR, HQ_WINDOW_SECONDS);
    if (!allowed) return bad("HQ needs a short break. Try again in a little while.", 429);

    const month = monthStart(new Date());
    const reserved = await admin.rpc("reserve_hq_call", {
      p_user: user.id,
      p_room: roomId,
      p_action: action,
      p_month: month,
      p_reserve: HQ_CALL_RESERVE_USD,
      p_cap: MONTHLY_CAP_USD,
      p_model: HQ_MODEL,
    });
    if (reserved.error) return bad("HQ couldn't check the monthly budget.", 500);

    const usage = await usageSnapshot(admin, month);
    if (!reserved.data) {
      await postPause(admin, roomId);
      return json({ paused: true, reply: HQ_PAUSE_MESSAGE, proposals: [], game: null, usage });
    }

    const reservationId = reserved.data as string;
    const apiKey = (Deno.env.get("XAI_API_KEY") ?? "").trim();
    if (!apiKey) {
      await admin.from("hq_usage").delete().eq("id", reservationId);
      return bad("HQ isn't connected yet. The owner still needs to set the xAI key.", 503);
    }

    try {
      const transcript = await transcriptFor(admin, roomId, action, text, membership.last_read_at);
      const completion = await callGrok(apiKey, action, text, profile.display_name, transcript);
      const parsed = parseHq(completion.content);
      const cost = costUsd(completion.promptTokens, completion.cachedTokens, completion.completionTokens);
      await admin.from("hq_usage").update({
        prompt_tokens: completion.promptTokens,
        cached_tokens: completion.cachedTokens,
        completion_tokens: completion.completionTokens,
        cost_usd: cost,
        model: HQ_MODEL,
      }).eq("id", reservationId);

      await admin.from("messages").insert({
        room_id: roomId,
        sender_id: HQ_PROFILE_ID,
        body: parsed.reply,
        kind: "text",
      });
      const after = await usageSnapshot(admin, month);
      return json({ paused: false, reply: parsed.reply, proposals: parsed.proposals, game: parsed.game, usage: after });
    } catch (error) {
      await admin.from("hq_usage").delete().eq("id", reservationId);
      throw error;
    }
  } catch (error) {
    return bad(publicError(error), 400);
  }
});

async function usageSnapshot(admin: ReturnType<typeof service>, month: string) {
  const spent = await admin.rpc("hq_month_spend", { p_month: month });
  const calls = await admin
    .from("hq_usage")
    .select("id", { count: "exact", head: true })
    .eq("month_start", month);
  return {
    month,
    spentUsd: Number(spent.data ?? 0),
    capUsd: MONTHLY_CAP_USD,
    calls: calls.count ?? 0,
  };
}

async function postPause(admin: ReturnType<typeof service>, roomId: string) {
  const { data: last } = await admin
    .from("messages")
    .select("body, sender_id")
    .eq("room_id", roomId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last?.sender_id === HQ_PROFILE_ID && last.body === HQ_PAUSE_MESSAGE) return;
  await admin.from("messages").insert({
    room_id: roomId,
    sender_id: HQ_PROFILE_ID,
    body: HQ_PAUSE_MESSAGE,
    kind: "text",
  });
}

async function transcriptFor(
  admin: ReturnType<typeof service>,
  roomId: string,
  action: string,
  text: string,
  lastRead: string | null,
) {
  const { data: rooms } = await admin.from("rooms").select("id, name, kind");
  const { data: people } = await admin.from("profiles").select("id, display_name, username");
  const names = new Map((people ?? []).map((person) => [person.id, person.display_name || person.username]));
  const roomNames = new Map((rooms ?? []).map((room) => [room.id, room.name]));

  const { data: active } = await admin
    .from("messages")
    .select("id, room_id, sender_id, body, kind, created_at")
    .eq("room_id", roomId)
    .order("created_at", { ascending: false })
    .limit(action === "summarize" ? 120 : 80);

  const { data: others } = await admin
    .from("messages")
    .select("id, room_id, sender_id, body, kind, created_at")
    .neq("room_id", roomId)
    .order("created_at", { ascending: false })
    .limit(120);

  const lines: string[] = [];
  const missedAfter = lastRead ? new Date(lastRead).getTime() : 0;
  for (const message of [...(active ?? [])].reverse()) {
    if (action === "summarize" && new Date(message.created_at).getTime() <= missedAfter) continue;
    lines.push(formatLine(roomNames.get(message.room_id) ?? "Room", names.get(message.sender_id) ?? "Someone", message));
  }
  lines.push("--- other rooms ---");
  const perRoom = new Map<string, number>();
  for (const message of others ?? []) {
    const count = perRoom.get(message.room_id) ?? 0;
    if (count >= 8) continue;
    perRoom.set(message.room_id, count + 1);
    lines.push(formatLine(roomNames.get(message.room_id) ?? "Room", names.get(message.sender_id) ?? "Someone", message));
  }

  const words = (text.toLowerCase().match(/[a-z0-9']{5,}/g) ?? [])
    .filter((word) => !["there", "about", "would", "could", "please", "family", "thanks", "which"].includes(word))
    .slice(0, 3);
  for (const word of words) {
    const { data: older } = await admin
      .from("messages")
      .select("room_id, sender_id, body, kind, created_at")
      .eq("room_id", roomId)
      .ilike("body", `%${word.replace(/[%_]/g, "")}%`)
      .order("created_at", { ascending: false })
      .limit(6);
    for (const message of older ?? []) {
      lines.push(formatLine(roomNames.get(message.room_id) ?? "Room", names.get(message.sender_id) ?? "Someone", message));
    }
  }

  const transcript = lines.join("\n").slice(-12000);
  return transcript || "(no messages yet)";
}

function formatLine(
  room: string,
  name: string,
  message: { body: string; kind: string },
): string {
  const body = message.kind === "photo"
    ? "(photo)"
    : message.kind === "voice"
      ? "(voice note)"
      : message.kind === "gif"
        ? "(GIF)"
        : message.kind === "sticker"
          ? `(sticker ${message.body})`
          : message.body.replace(/\s+/g, " ").slice(0, 240);
  return `[${room}] ${name}: ${body}`;
}

async function callGrok(apiKey: string, action: string, text: string, name: string, transcript: string) {
  const response = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: HQ_MODEL,
      reasoning_effort: "none",
      temperature: 0.7,
      max_tokens: 700,
      messages: [
        {
          role: "system",
          content: [
            "You are HQ, the helper in Wilcoxson family chat. The people are adults in one extended family.",
            "Be warm, brief, and a little playful. Use only the transcript. Do not invent messages.",
            "Reply with JSON only, no markdown fences:",
            '{"reply":"","proposals":[{"title":"","details":"","assignee":"","due_on":""}],"game":null}',
            "game is null, or {\"type\":\"trivia\",\"prompt\":\"\",\"answer\":\"\"}.",
            "mention and ask: answer in reply. proposals empty. game null.",
            "summarize: a short list of what they missed.",
            "tasks: up to 5 real tasks grounded in the chat. Do not claim you already added them.",
            "plan: a friendly plan for a dinner, trip, or party, plus useful proposals.",
            "joke: one clean family joke in reply.",
            "trivia: game is one question and a short answer. reply is the question only, never the answer.",
            "Keep reply under 120 words.",
          ].join("\n"),
        },
        {
          role: "user",
          content: `Action: ${action}\nAsked by: ${name}\nRequest: ${text || "(none)"}\n\nTranscript:\n${transcript}`,
        },
      ],
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("HQ couldn't answer just now. Try again in a minute.");
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new Error("HQ couldn't answer just now. Try again in a minute.");
  const usage = payload.usage ?? {};
  return {
    content,
    promptTokens: Number(usage.prompt_tokens ?? Math.ceil((text.length + transcript.length) / 4)),
    cachedTokens: Number(usage.prompt_tokens_details?.cached_tokens ?? 0),
    completionTokens: Number(usage.completion_tokens ?? Math.ceil(content.length / 4)),
  };
}

function parseHq(content: string): { reply: string; proposals: Proposal[]; game: Game } {
  const trimmed = content.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const replyRaw = typeof parsed.reply === "string" ? parsed.reply.trim() : "";
    const proposals = Array.isArray(parsed.proposals) ? parsed.proposals.slice(0, 5).flatMap(cleanProposal) : [];
    let game: Game = null;
    const rawGame = parsed.game as Record<string, unknown> | null;
    if (rawGame && rawGame.type === "trivia" && typeof rawGame.prompt === "string") {
      game = {
        type: "trivia",
        prompt: rawGame.prompt.slice(0, 300),
        answer: typeof rawGame.answer === "string" ? rawGame.answer.slice(0, 300) : "",
      };
    }
    const reply = (replyRaw || game?.prompt || "I'm here.").slice(0, 2000);
    return { reply, proposals, game };
  } catch {
    return { reply: trimmed.slice(0, 2000) || "I'm here.", proposals: [], game: null };
  }
}

function cleanProposal(value: unknown): Proposal[] {
  if (!value || typeof value !== "object") return [];
  const row = value as Record<string, unknown>;
  const title = validateTaskTitle(typeof row.title === "string" ? row.title : "");
  if (!title.ok) return [];
  const due = typeof row.due_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.due_on) ? row.due_on : "";
  return [{
    title: title.title,
    details: typeof row.details === "string" ? row.details.slice(0, 500) : "",
    assignee: typeof row.assignee === "string" ? row.assignee.trim().toLowerCase().slice(0, 20) : "",
    dueOn: due,
  }];
}
