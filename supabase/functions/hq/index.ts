import { limit, requireUser, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError, readJson, str } from "../_shared/http.ts";
import {
  HQ_CALL_RESERVE_USD,
  HQ_LIMIT_PER_HOUR,
  HQ_MODEL,
  HQ_NOT_IN_ROOM,
  HQ_NOT_SET_UP,
  HQ_PAUSE_MESSAGE,
  HQ_PROFILE_ID,
  HQ_WINDOW_SECONDS,
  MONTHLY_CAP_USD,
  costUsd,
  hqIntent,
  mentionsHq,
  monthStart,
  parseReminderDue,
  validateTaskTitle,
} from "../_shared/policy.ts";

type Game = { type: "trivia"; prompt: string; answer: string } | null;
type ChecklistItem = { label: string; assignee: string };
type PlannedTask = { title: string; assignee: string; dueOn: string };

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const user = await requireUser(req);
    if (!user) return bad("Sign in first.", 401);
    const body = await readJson(req);
    const roomId = str(body.roomId);
    const text = str(body.text).slice(0, 2000);
    if (!/^[0-9a-f-]{36}$/i.test(roomId)) return bad("Pick a room first.");
    if (!mentionsHq(text)) return bad("Mention @HQ in a message and I'll answer.");

    const admin = service();
    const { data: profile } = await admin
      .from("profiles")
      .select("id, username, display_name, role, removed_at, is_kid")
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

    await admin.from("hq_prompts").insert({
      user_id: user.id,
      room_id: roomId,
      body: text,
      is_kid: Boolean(profile.is_kid),
    });

    const { data: hqSeat } = await admin
      .from("room_members")
      .select("user_id")
      .eq("room_id", roomId)
      .eq("user_id", HQ_PROFILE_ID)
      .maybeSingle();
    if (!hqSeat) {
      await postHq(admin, roomId, HQ_NOT_IN_ROOM);
      return json({ paused: false, reply: HQ_NOT_IN_ROOM, game: null, usage: await usageSnapshot(admin, monthStart(new Date())) });
    }

    const apiKey = (Deno.env.get("XAI_API_KEY") ?? "").trim();
    if (!apiKey) {
      await postHq(admin, roomId, HQ_NOT_SET_UP);
      return json({ paused: false, reply: HQ_NOT_SET_UP, game: null, usage: await usageSnapshot(admin, monthStart(new Date())) });
    }

    const allowed = await limit(admin, `hq:${user.id}`, HQ_LIMIT_PER_HOUR, HQ_WINDOW_SECONDS);
    if (!allowed) return bad("HQ needs a short break. Try again in a little while.", 429);

    const intent = hqIntent(text);
    const month = monthStart(new Date());
    const reserved = await admin.rpc("reserve_hq_call", {
      p_user: user.id,
      p_room: roomId,
      p_action: intent,
      p_month: month,
      p_reserve: HQ_CALL_RESERVE_USD,
      p_cap: MONTHLY_CAP_USD,
      p_model: HQ_MODEL,
    });
    if (reserved.error) return bad("HQ couldn't check the monthly budget.", 500);
    if (!reserved.data) {
      await postPause(admin, roomId);
      return json({ paused: true, reply: HQ_PAUSE_MESSAGE, game: null, usage: await usageSnapshot(admin, month) });
    }

    const reservationId = reserved.data as string;
    try {
      const { data: hqRooms } = await admin.from("room_members").select("room_id").eq("user_id", HQ_PROFILE_ID);
      const allowedRooms = new Set((hqRooms ?? []).map((row) => row.room_id as string));
      const transcript = await transcriptFor(admin, roomId, intent, text, membership.last_read_at, allowedRooms);
      const completion = await callGrok(apiKey, intent, text, profile.display_name, transcript);
      const parsed = parseHq(completion.content);
      const cost = costUsd(completion.promptTokens, completion.cachedTokens, completion.completionTokens);
      await admin.from("hq_usage").update({
        prompt_tokens: completion.promptTokens,
        cached_tokens: completion.cachedTokens,
        completion_tokens: completion.completionTokens,
        cost_usd: cost,
        model: HQ_MODEL,
      }).eq("id", reservationId);

      await postHq(admin, roomId, parsed.reply);
      if (intent === "plan" && parsed.checklist.length) {
        await savePlan(admin, roomId, parsed.planTitle || "Family plan", parsed.checklist, parsed.tasks);
      }
      if (intent === "reminder") {
        const due = parsed.dueAt ? new Date(parsed.dueAt) : parseReminderDue(text, new Date());
        if (due && due.getTime() > Date.now() - 60_000) {
          await admin.from("reminders").insert({
            room_id: roomId,
            created_by: user.id,
            body: parsed.reminderBody || text.replace(/@hq/gi, "").trim().slice(0, 300),
            due_at: due.toISOString(),
          });
        }
      }
      return json({ paused: false, reply: parsed.reply, game: parsed.game, usage: await usageSnapshot(admin, month) });
    } catch (error) {
      await admin.from("hq_usage").delete().eq("id", reservationId);
      throw error;
    }
  } catch (error) {
    return bad(publicError(error), 400);
  }
});

async function postHq(admin: ReturnType<typeof service>, roomId: string, body: string) {
  await admin.from("messages").insert({
    room_id: roomId,
    sender_id: HQ_PROFILE_ID,
    body: body.slice(0, 2000),
    kind: "text",
  });
}

async function savePlan(
  admin: ReturnType<typeof service>,
  roomId: string,
  title: string,
  checklist: ChecklistItem[],
  tasks: PlannedTask[],
) {
  const { data: card } = await admin.from("plan_cards").insert({ room_id: roomId, title: title.slice(0, 120) }).select("id").single();
  if (!card) return;
  const { data: people } = await admin.from("profiles").select("id, username, display_name");
  const byName = new Map<string, string>();
  for (const person of people ?? []) {
    if (person.username) byName.set(String(person.username).toLowerCase(), person.id);
    if (person.display_name) byName.set(String(person.display_name).toLowerCase(), person.id);
  }
  await admin.from("plan_items").insert(checklist.slice(0, 8).map((item, index) => ({
    plan_id: card.id,
    label: item.label.slice(0, 200),
    assignee_id: byName.get(item.assignee.toLowerCase()) ?? null,
    position: index,
  })));
  const taskRows = tasks.filter((task) => task.assignee && byName.has(task.assignee.toLowerCase())).slice(0, 8);
  if (taskRows.length) {
    await admin.from("tasks").insert(taskRows.map((task, index) => ({
      title: task.title.slice(0, 120),
      details: "",
      status: "todo",
      assignee_id: byName.get(task.assignee.toLowerCase()) ?? null,
      due_on: /^\d{4}-\d{2}-\d{2}$/.test(task.dueOn) ? task.dueOn : null,
      position: index,
      created_by: HQ_PROFILE_ID,
    })));
  }
}

async function usageSnapshot(admin: ReturnType<typeof service>, month: string) {
  const spent = await admin.rpc("hq_month_spend", { p_month: month });
  const calls = await admin.from("hq_usage").select("id", { count: "exact", head: true }).eq("month_start", month);
  return { month, spentUsd: Number(spent.data ?? 0), capUsd: MONTHLY_CAP_USD, calls: calls.count ?? 0 };
}

async function postPause(admin: ReturnType<typeof service>, roomId: string) {
  const { data: last } = await admin.from("messages").select("body, sender_id").eq("room_id", roomId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (last?.sender_id === HQ_PROFILE_ID && last.body === HQ_PAUSE_MESSAGE) return;
  await postHq(admin, roomId, HQ_PAUSE_MESSAGE);
}

async function transcriptFor(
  admin: ReturnType<typeof service>,
  roomId: string,
  intent: string,
  text: string,
  lastRead: string | null,
  allowedRooms: Set<string>,
) {
  const { data: rooms } = await admin.from("rooms").select("id, name").in("id", [...allowedRooms]);
  const { data: people } = await admin.from("profiles").select("id, display_name, username");
  const names = new Map((people ?? []).map((person) => [person.id, person.display_name || person.username]));
  const roomNames = new Map((rooms ?? []).map((room) => [room.id, room.name]));
  const { data: active } = await admin.from("messages").select("room_id, sender_id, body, kind, created_at").eq("room_id", roomId).order("created_at", { ascending: false }).limit(intent === "catchup" ? 120 : 60);
  const everywhere = /everywhere|all rooms|whole family/.test(text.toLowerCase());
  const lines: string[] = [];
  const missedAfter = lastRead ? new Date(lastRead).getTime() : 0;
  for (const message of [...(active ?? [])].reverse()) {
    if (intent === "catchup" && new Date(message.created_at).getTime() <= missedAfter) continue;
    lines.push(formatLine(roomNames.get(message.room_id) ?? "Room", names.get(message.sender_id) ?? "Someone", message));
  }
  if (everywhere || intent !== "catchup") {
    const otherIds = [...allowedRooms].filter((id) => id !== roomId);
    if (otherIds.length) {
      const { data: others } = await admin.from("messages").select("room_id, sender_id, body, kind, created_at").in("room_id", otherIds).order("created_at", { ascending: false }).limit(80);
      const perRoom = new Map<string, number>();
      lines.push("--- other rooms HQ is in ---");
      for (const message of others ?? []) {
        const count = perRoom.get(message.room_id) ?? 0;
        if (count >= 6) continue;
        perRoom.set(message.room_id, count + 1);
        lines.push(formatLine(roomNames.get(message.room_id) ?? "Room", names.get(message.sender_id) ?? "Someone", message));
      }
    }
  }
  return lines.join("\n").slice(-12000) || "(no messages yet)";
}

function formatLine(room: string, name: string, message: { body: string; kind: string }): string {
  const body = message.kind === "photo" ? "(photo)" : message.kind === "voice" ? "(voice note)" : message.kind === "gif" ? "(GIF)" : message.kind === "sticker" ? `(sticker ${message.body})` : message.body.replace(/\s+/g, " ").slice(0, 240);
  return `[${room}] ${name}: ${body}`;
}

async function callGrok(apiKey: string, intent: string, text: string, name: string, transcript: string) {
  const response = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: HQ_MODEL,
      reasoning_effort: "none",
      temperature: 0.6,
      max_tokens: 500,
      messages: [
        {
          role: "system",
          content: [
            "You are HQ, a warm, brief family friend in a private group chat. Short replies by default, under 70 words.",
            "Use only the transcript. Do not invent messages. Everyone gets the same straightforward answer.",
            "Reply with JSON only, no markdown fences:",
            '{"reply":"","plan_title":"","checklist":[{"label":"","assignee":""}],"tasks":[{"title":"","assignee":"","due_on":""}],"reminder":null,"game":null}',
            "reminder is null or {\"body\":\"\",\"due_at\":\"ISO-8601\"}.",
            "game is null or {\"type\":\"trivia\",\"prompt\":\"\",\"answer\":\"\"}. For trivia, reply is the question only.",
            "catchup: summarize what they missed, as a short list.",
            "plan: reply is the plan. checklist is the shared list. tasks only when a person is named, with their username in assignee.",
            "reminder: reply confirms the reminder. due_at must be in the future.",
            "answer, joke: just reply. checklist empty.",
          ].join("\n"),
        },
        { role: "user", content: `Intent: ${intent}\nAsked by: ${name}\nMessage: ${text}\n\nTranscript:\n${transcript}` },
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

function parseHq(content: string) {
  const trimmed = content.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const empty = { reply: trimmed.slice(0, 700) || "I'm here.", planTitle: "", checklist: [] as ChecklistItem[], tasks: [] as PlannedTask[], dueAt: "", reminderBody: "", game: null as Game };
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const replyRaw = typeof parsed.reply === "string" ? parsed.reply.trim() : "";
    const checklist = Array.isArray(parsed.checklist) ? parsed.checklist.slice(0, 8).flatMap(cleanItem) : [];
    const tasks = Array.isArray(parsed.tasks) ? parsed.tasks.slice(0, 8).flatMap(cleanTask) : [];
    const reminder = parsed.reminder as Record<string, unknown> | null;
    let game: Game = null;
    const rawGame = parsed.game as Record<string, unknown> | null;
    if (rawGame && rawGame.type === "trivia" && typeof rawGame.prompt === "string") {
      game = { type: "trivia", prompt: rawGame.prompt.slice(0, 300), answer: typeof rawGame.answer === "string" ? rawGame.answer.slice(0, 300) : "" };
    }
    return {
      reply: (replyRaw || game?.prompt || "I'm here.").slice(0, 700),
      planTitle: typeof parsed.plan_title === "string" ? parsed.plan_title.slice(0, 120) : "",
      checklist,
      tasks,
      dueAt: reminder && typeof reminder.due_at === "string" ? reminder.due_at : "",
      reminderBody: reminder && typeof reminder.body === "string" ? reminder.body.slice(0, 300) : "",
      game,
    };
  } catch {
    return empty;
  }
}

function cleanItem(value: unknown): ChecklistItem[] {
  if (!value || typeof value !== "object") return [];
  const row = value as Record<string, unknown>;
  const label = typeof row.label === "string" ? row.label.trim() : "";
  if (!label) return [];
  return [{ label: label.slice(0, 200), assignee: typeof row.assignee === "string" ? row.assignee.trim().toLowerCase().slice(0, 40) : "" }];
}

function cleanTask(value: unknown): PlannedTask[] {
  if (!value || typeof value !== "object") return [];
  const row = value as Record<string, unknown>;
  const title = validateTaskTitle(typeof row.title === "string" ? row.title : "");
  const assignee = typeof row.assignee === "string" ? row.assignee.trim().toLowerCase() : "";
  if (!title.ok || !assignee) return [];
  const due = typeof row.due_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.due_on) ? row.due_on : "";
  return [{ title: title.title, assignee, dueOn: due }];
}
