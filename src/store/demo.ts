import { chimeWav, DEMO_GIFS, picnicSvg } from "../demo/art";
import {
  HQ_PAUSE_MESSAGE,
  HQ_PROFILE_ID,
  INVITE_LIMIT_PER_HOUR,
  MESSAGE_LIMIT_PER_MINUTE,
  MONTHLY_CAP_USD,
  PALETTE,
  canRemoveMember,
  capAllowsCall,
  costUsd,
  inviteExpiresAt,
  inviteUsable,
  isPastRetention,
  mentionsHq,
  HQ_NOT_IN_ROOM,
  canSetKidFlag,
  canToggleHq,
  hqIntent,
  monthStart,
  parseReminderDue,
  normalizeNewAccount,
  validateBody,
  validatePassword,
  validateRoomName,
  validateTaskTitle,
  validateUsername,
} from "../../supabase/functions/_shared/policy";
import { createEmitter } from "./emitter";
import type {
  AppState,
  GameCard,
  GifHit,
  HqAction,
  HubStore,
  Invite,
  Message,
  Profile,
  PlanCard,
  PlanItem,
  Proposal,
  ReminderItem,
  Room,
  Task,
  TaskStatus,
  ThemeName,
} from "./types";

const morgan = "11111111-1111-4111-8111-111111111111";
const june = "22222222-2222-4222-8222-222222222222";
const cal = "33333333-3333-4333-8333-333333333333";
const priya = "44444444-4444-4444-8444-444444444444";
const ben = "55555555-5555-4555-8555-555555555555";
const kiddo = "88888888-8888-4888-8888-888888888888";
const family = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const reunion = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const tacoRoom = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const dmJune = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";

const messageId = (n: number) => `66666666-6666-4666-8666-${String(n).padStart(12, "0")}`;
const taskId = (n: number) => `77777777-7777-4777-8777-${String(n).padStart(12, "0")}`;

const jokes = [
  "Why did the porch light apply for a job? It already knew how to make the whole family look good.",
  "Uncle Cal's taco recipe has two ingredients: confidence, and a second taco.",
  "I asked the folding chairs for a status update. They said they're sitting on it.",
  "What's a family reunion's favorite dance? The headcount.",
];

const trivia = [
  { prompt: "Which fruit is a berry, botanically speaking: a strawberry or a banana?", answer: "A banana. The strawberry is the impostor at the picnic." },
  { prompt: "What is the only continent with no native ants?", answer: "Antarctica. The porch stays ant-free if you move it there." },
  { prompt: "How many legs does a shrimp have?", answer: "Ten. Cal still says the answer is 'enough for a taco.'" },
];

function ago(now: Date, hours: number) {
  return new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString();
}

function dayOffset(now: Date, days: number) {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function uid() {
  return crypto.randomUUID();
}

function dmKey(a: string, b: string) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function createDemoStore(options?: { now?: Date; animate?: boolean; reason?: string }): HubStore {
  const now = () => options?.now ?? new Date();
  const clock = now();
  const photo = picnicSvg();
  const voice = chimeWav();
  const profiles: Profile[] = [
    person(morgan, "morgan", "Morgan Wilcoxson", PALETTE[0], "owner", "dark", "morgan@example.com"),
    person(june, "june", "June Harlan", PALETTE[1], "member", "dark", "june@example.com"),
    person(cal, "cal", "Cal Harlan", PALETTE[2], "member", "dark", null),
    person(priya, "priya", "Priya Shah", PALETTE[3], "member", "dark", null),
    person(ben, "ben", "Ben Wilcoxson", PALETTE[4], "member", "dark", null),
    person(HQ_PROFILE_ID, "hq", "HQ", "#3b82f6", "hq", "dark", null),
    person(kiddo, "kiddo", "Kid account", "#0e8a8a", "member", "dark", null, true),
  ];
  const rooms: Room[] = [
    { id: family, name: "Family", kind: "family", dmKey: null, createdAt: ago(clock, 400) },
    { id: reunion, name: "Reunion Saturday", kind: "group", dmKey: null, createdAt: ago(clock, 30) },
    { id: tacoRoom, name: "Taco Tuesday", kind: "group", dmKey: null, createdAt: ago(clock, 80) },
    { id: dmJune, name: "Direct message", kind: "dm", dmKey: dmKey(morgan, june), createdAt: ago(clock, 5) },
  ];
  const messages: Message[] = [
    msg(1, family, ben, "Who's bringing the folding chairs on Saturday?", "text", null, ago(clock, 2)),
    msg(2, family, june, "I've got six chairs and the potato salad.", "text", null, ago(clock, 1.8)),
    msg(3, family, priya, "I can grab ice on the way from the store.", "text", messageId(1), ago(clock, 1.7)),
    msg(4, family, morgan, "REUNION SATURDAY", "shout", null, ago(clock, 1.5)),
    msg(5, family, cal, "taco", "sticker", null, ago(clock, 1.4)),
    msg(6, family, priya, "The picnic table is already in the shade.", "photo", null, ago(clock, 1.2), photo),
    msg(7, family, ben, "I'll be there by noon.", "voice", null, ago(clock, 1), voice),
    msg(8, family, HQ_PROFILE_ID, "I'll keep an eye on the plan. Mention me with @HQ if you want a checklist.", "text", null, ago(clock, 0.9)),
    msg(9, family, june, "Cal, don't forget the speaker.", "text", null, ago(clock, 0.35)),
    msg(10, reunion, june, "The cabin sleeps eight if we use the extra room for bags. Adults only this year.", "text", null, ago(clock, 3)),
    msg(11, reunion, ben, "I'll send the map pin tonight.", "text", null, ago(clock, 0.5)),
    msg(12, tacoRoom, cal, "Tuesday. My place. Bring your appetite.", "text", null, ago(clock, 26)),
    msg(13, tacoRoom, priya, "I'll bring the salsa verde.", "text", null, ago(clock, 25)),
    msg(14, dmJune, june, "Don't tell Cal, but the grill tongs are wrapped and in my closet.", "text", null, ago(clock, 4)),
    msg(15, dmJune, morgan, "Your secret is safe with me.", "text", null, ago(clock, 3.8)),
  ];
  const archiveMessages: Message[] = [
    msg(90, family, ben, "This cooler note is from last season.", "photo", null, new Date(clock.getTime() - 100 * 24 * 60 * 60 * 1000).toISOString(), photo),
  ];
  const tasks: Task[] = [
    task(1, "Pack the folding chairs", ben, "todo", dayOffset(clock, 4), 0, morgan, ago(clock, 2)),
    task(2, "Buy the ice", priya, "todo", dayOffset(clock, 4), 1, priya, ago(clock, 1.7)),
    task(3, "Potato salad", june, "doing", dayOffset(clock, 4), 0, june, ago(clock, 1.8)),
    task(4, "Send the map pin", ben, "doing", dayOffset(clock, 1), 1, ben, ago(clock, 0.5)),
    task(5, "Confirm the headcount", morgan, "done", null, 0, morgan, ago(clock, 5)),
  ];
  const archiveTasks: Task[] = [
    task(90, "Return the cooler", cal, "done", null, 0, morgan, new Date(clock.getTime() - 100 * 24 * 60 * 60 * 1000).toISOString()),
  ];
  const reactions = [
    { messageId: messageId(4), userId: june, emoji: "❤️" },
    { messageId: messageId(4), userId: priya, emoji: "🎉" },
    { messageId: messageId(4), userId: ben, emoji: "👍" },
  ];
  const lastRead: Record<string, string> = {
    [family]: clock.toISOString(),
    [reunion]: ago(clock, 2),
    [tacoRoom]: clock.toISOString(),
    [dmJune]: clock.toISOString(),
  };

  const emitter = createEmitter<AppState>({
    ready: true,
    mode: "demo",
    me: null,
    needsOwner: false,
    passwordRecovery: false,
    profiles,
    rooms,
    messages,
    reactions,
    tasks,
    invites: [],
    typing: [],
    onlineIds: [june, priya, HQ_PROFILE_ID],
    activeRoomId: family,
    proposals: [],
    game: null,
    usage: { month: monthStart(clock), spentUsd: 0.42, capUsd: MONTHLY_CAP_USD, calls: 18 },
    toasts: [],
    unread: unreadFor(messages, lastRead, morgan),
    lastRead,
    error: null,
    notice: null,
    burst: 0,
    hqRoomIds: [family, reunion, tacoRoom, dmJune],
    plans: [{ id: "plan-sample", roomId: family, title: "Saturday dinner", createdAt: ago(clock, 1) }],
    planItems: [
      { id: "item-1", planId: "plan-sample", label: "June brings the salad", done: true, assigneeId: june, position: 0 },
      { id: "item-2", planId: "plan-sample", label: "Priya brings the ice", done: false, assigneeId: priya, position: 1 },
    ],
    reminders: [{ id: "rem-1", roomId: family, body: "Start the grill", dueAt: new Date(clock.getTime() + 2 * 60 * 60 * 1000).toISOString(), firedAt: null }],
    catchup: {
      id: "catchup-sample",
      summary: "While you were away: June has the chairs, Priya will grab ice, and Saturday dinner is at 6.",
      createdAt: clock.toISOString(),
    },
    kidPrompts: [{ id: "prompt-1", userId: kiddo, roomId: family, body: "@HQ what time is dinner?", createdAt: ago(clock, 3) }],
    demoReason:
      options?.reason ??
      "This is a made-up family so you can click through everything. Nothing is saved to a server.",
  });

  if (options?.animate && typeof window !== "undefined") {
    window.setInterval(() => {
      const state = emitter.get();
      if (!state.me) return;
      emitter.patch({ typing: [{ roomId: family, userId: priya }] });
      window.setTimeout(() => {
        if (emitter.get().typing.some((row) => row.userId === priya)) emitter.patch({ typing: [] });
      }, 2500);
    }, 20000);
  }

  function requireMe() {
    const me = emitter.get().me;
    if (!me) throw new Error("Step inside the demo first.");
    return me;
  }

  const store: HubStore = {
    subscribe: emitter.subscribe,
    getSnapshot: emitter.get,
    enterDemo() {
      const state = emitter.get();
      const me = state.profiles.find((profile) => profile.id === morgan) ?? null;
      emitter.patch({ me, activeRoomId: state.activeRoomId ?? family, error: null });
    },
    async signIn(username, password) {
      const parsed = validateUsername(username);
      if (!parsed.ok || parsed.username !== "morgan" || password !== "porchlight") {
        throw new Error("Demo sign-in is morgan / porchlight. Or just step inside.");
      }
      store.enterDemo();
    },
    async signOut() {
      emitter.patch({ me: null, passwordRecovery: false });
    },
    async bootstrapOwner() {
      throw new Error("Demo mode already has an owner: Morgan. Step inside to look around.");
    },
    async redeemInvite(token, input) {
      if (token === "expired-demo") throw new Error("This invite expired. Ask for a new one.");
      const state = emitter.get();
      const invite = state.invites.find((item) => item.token === token) ?? null;
      const check = inviteUsable(
        invite ? { expiresAt: invite.expiresAt, usedAt: invite.usedAt } : null,
        now(),
      );
      if (!check.ok) throw new Error(check.reason);
      const account = normalizeNewAccount(input);
      if (!account.ok) throw new Error(account.reason);
      if (state.profiles.some((profile) => profile.username === account.username && !profile.removedAt)) {
        throw new Error("That username is taken.");
      }
      const profile = person(
        uid(),
        account.username,
        account.displayName,
        PALETTE[state.profiles.filter((item) => item.role !== "hq").length % PALETTE.length],
        "member",
        "dark",
        account.recoveryEmail,
      );
      emitter.patch({
        profiles: [...state.profiles, profile],
        invites: state.invites.map((item) =>
          item.id === invite!.id ? { ...item, usedAt: now().toISOString(), usedBy: profile.id } : item,
        ),
        notice: `${profile.displayName} joined the porch.`,
      });
      if (!emitter.get().me) store.enterDemo();
    },
    async requestReset(username) {
      const parsed = validateUsername(username);
      if (!parsed.ok) throw new Error("No member uses that username.");
      const profile = emitter.get().profiles.find((item) => item.username === parsed.username && !item.removedAt);
      if (!profile || profile.role === "hq") throw new Error("No member uses that username.");
      if (!profile.recoveryEmail) {
        return "No email is saved for that username. Ask the owner to set a new password.";
      }
      return "A reset link is on the way. In demo mode, no email is actually sent.";
    },
    async completeReset(password) {
      const parsed = validatePassword(password);
      if (!parsed.ok) throw new Error(parsed.reason);
      emitter.patch({ passwordRecovery: false, notice: "Password saved. In demo mode it isn't stored on a server." });
    },
    async sendMessage(input) {
      const me = requireMe();
      const state = emitter.get();
      const recent = state.messages.filter(
        (message) => message.senderId === me.id && now().getTime() - new Date(message.createdAt).getTime() < 60_000,
      ).length;
      if (recent >= MESSAGE_LIMIT_PER_MINUTE) throw new Error("Slow down a little. You can send 30 messages a minute.");
      const kind = input.kind;
      let body = input.body;
      let mediaUrl: string | null = null;
      let gifUrl: string | null = null;
      if (kind === "photo" || kind === "voice") {
        if (!input.file) throw new Error(kind === "photo" ? "Choose a photo first." : "Record a voice note first.");
        mediaUrl = await fileToDataUrl(input.file);
        body = input.body.trim();
      } else if (kind === "gif") {
        if (!input.gifUrl?.startsWith("demo:")) throw new Error("Pick a GIF from the picker.");
        gifUrl = input.gifUrl;
        body = "";
      } else if (kind === "sticker") {
        body = input.body;
      }
      const checked = kind === "photo" || kind === "voice" || kind === "gif"
        ? { ok: true as const, body }
        : validateBody(kind, body);
      if (!checked.ok) throw new Error(checked.reason);
      const message: Message = {
        id: uid(),
        roomId: input.roomId,
        senderId: me.id,
        body: checked.body,
        kind,
        replyTo: input.replyTo ?? null,
        mediaUrl,
        gifUrl,
        createdAt: now().toISOString(),
      };
      const burst = kind === "shout" ? state.burst + 1 : state.burst;
      emitter.patch({ messages: [...state.messages, message], burst, error: null });
      if (kind === "text" && mentionsHq(checked.body)) await store.askHq("mention", checked.body);
    },
    async deleteMessage(id) {
      const me = requireMe();
      const message = emitter.get().messages.find((item) => item.id === id);
      if (!message || message.senderId !== me.id) throw new Error("You can delete your own messages.");
      emitter.patch({
        messages: emitter.get().messages.filter((item) => item.id !== id),
        reactions: emitter.get().reactions.filter((item) => item.messageId !== id),
      });
    },
    async toggleReaction(messageIdValue, emoji) {
      const me = requireMe();
      const reactionsNow = emitter.get().reactions;
      const exists = reactionsNow.some(
        (item) => item.messageId === messageIdValue && item.userId === me.id && item.emoji === emoji,
      );
      emitter.patch({
        reactions: exists
          ? reactionsNow.filter(
              (item) => !(item.messageId === messageIdValue && item.userId === me.id && item.emoji === emoji),
            )
          : [...reactionsNow, { messageId: messageIdValue, userId: me.id, emoji }],
      });
    },
    setTyping() {
      return undefined;
    },
    setActiveRoom(roomId) {
      const state = emitter.get();
      const last = { ...state.lastRead, [roomId]: now().toISOString() };
      const unread = { ...state.unread, [roomId]: 0 };
      emitter.patch({ activeRoomId: roomId, lastRead: last, unread });
    },
    async createRoom(name) {
      const me = requireMe();
      const parsed = validateRoomName(name);
      if (!parsed.ok) throw new Error(parsed.reason);
      const room: Room = { id: uid(), name: parsed.name, kind: "group", dmKey: null, createdAt: now().toISOString() };
      emitter.patch({
        rooms: [...emitter.get().rooms, room],
        hqRoomIds: [...emitter.get().hqRoomIds, room.id],
        activeRoomId: room.id,
        notice: `${me.displayName} opened ${room.name}.`,
      });
    },
    async openDm(userId) {
      const me = requireMe();
      const other = emitter.get().profiles.find((profile) => profile.id === userId && !profile.removedAt);
      if (!other || other.role === "hq" || other.id === me.id) throw new Error("Pick a family member.");
      const key = dmKey(me.id, other.id);
      const existing = emitter.get().rooms.find((room) => room.dmKey === key);
      if (existing) {
        store.setActiveRoom(existing.id);
        return existing.id;
      }
      const room: Room = {
        id: uid(),
        name: "Direct message",
        kind: "dm",
        dmKey: key,
        createdAt: now().toISOString(),
      };
      emitter.patch({ rooms: [...emitter.get().rooms, room], hqRoomIds: [...emitter.get().hqRoomIds, room.id], activeRoomId: room.id });
      return room.id;
    },
    async createInvite() {
      requireMe();
      const state = emitter.get();
      const recent = state.invites.filter(
        (invite) => now().getTime() - new Date(invite.expiresAt).getTime() + 7 * 24 * 60 * 60 * 1000 < 60 * 60 * 1000,
      ).length;
      if (recent >= INVITE_LIMIT_PER_HOUR) {
        throw new Error("Invite limit reached. You can make 5 invites an hour.");
      }
      const invite: Invite = {
        id: uid(),
        token: crypto.getRandomValues(new Uint8Array(32)).reduce((text, byte) => text + byte.toString(16).padStart(2, "0"), ""),
        expiresAt: inviteExpiresAt(now()).toISOString(),
        usedAt: null,
        usedBy: null,
      };
      emitter.patch({ invites: [invite, ...state.invites] });
      return invite;
    },
    async removeMember(userId) {
      const me = requireMe();
      const target = emitter.get().profiles.find((profile) => profile.id === userId && !profile.removedAt) ?? null;
      const check = canRemoveMember(me, target);
      if (!check.ok) throw new Error(check.reason);
      emitter.patch({
        profiles: emitter.get().profiles.map((profile) =>
          profile.id === userId ? { ...profile, removedAt: now().toISOString() } : profile,
        ),
        notice: `${target!.displayName} was removed. Old messages keep their name.`,
      });
    },
    async addTask(input) {
      const me = requireMe();
      const title = validateTaskTitle(input.title);
      if (!title.ok) throw new Error(title.reason);
      const column = emitter.get().tasks.filter((item) => item.status === "todo");
      const taskItem: Task = {
        id: uid(),
        title: title.title,
        details: (input.details ?? "").slice(0, 500),
        status: "todo",
        assigneeId: input.assigneeId,
        dueOn: input.dueOn,
        position: column.length,
        createdBy: me.id,
        createdAt: now().toISOString(),
      };
      emitter.patch({ tasks: [...emitter.get().tasks, taskItem] });
    },
    async updateTask(id, patch) {
      requireMe();
      emitter.patch({
        tasks: emitter.get().tasks.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      });
    },
    async moveTask(id, status, index) {
      requireMe();
      const current = emitter.get().tasks.find((item) => item.id === id);
      if (!current) return;
      const moving = { ...current, status };
      const others = emitter.get().tasks.filter((item) => item.id !== id);
      const column = others.filter((item) => item.status === status);
      const rest = others.filter((item) => item.status !== status);
      column.splice(Math.max(0, Math.min(index, column.length)), 0, moving);
      column.forEach((item, position) => {
        item.position = position;
      });
      const doneBurst = status === "done" && current.status !== "done";
      emitter.patch({
        tasks: [...rest, ...column],
        burst: doneBurst ? emitter.get().burst + 1 : emitter.get().burst,
      });
    },
    async deleteTask(id) {
      requireMe();
      emitter.patch({ tasks: emitter.get().tasks.filter((item) => item.id !== id) });
    },
    async setTheme(theme) {
      const me = requireMe();
      replaceProfile({ ...me, theme });
    },
    async updateMe(patch) {
      const me = requireMe();
      const next = { ...me };
      if (patch.displayName !== undefined) {
        const displayName = patch.displayName.trim().replace(/\s+/g, " ");
        if (!displayName || displayName.length > 40) throw new Error("Names can be up to 40 characters.");
        next.displayName = displayName;
      }
      if (patch.username !== undefined) {
        const parsed = validateUsername(patch.username);
        if (!parsed.ok) throw new Error(parsed.reason);
        if (emitter.get().profiles.some((profile) => profile.username === parsed.username && profile.id !== me.id && !profile.removedAt)) {
          throw new Error("That username is taken.");
        }
        next.username = parsed.username;
      }
      if (patch.color !== undefined) {
        if (!/^#[0-9a-f]{6}$/i.test(patch.color)) throw new Error("Pick a color from the row.");
        next.color = patch.color.toLowerCase();
      }
      if (patch.recoveryEmail !== undefined) {
        const account = normalizeNewAccount({
          username: next.username,
          password: "placeholder1",
          recoveryEmail: patch.recoveryEmail,
        });
        if (!account.ok) throw new Error(account.reason);
        next.recoveryEmail = account.recoveryEmail;
      }
      if (patch.avatarFile) next.avatarUrl = await fileToDataUrl(patch.avatarFile);
      replaceProfile(next);
      emitter.patch({ notice: "Profile saved on this device." });
    },
    async askHq(_action, text = "") {
      const state = emitter.get();
      const me = requireMe();
      const roomId = state.activeRoomId;
      if (!roomId) throw new Error("Pick a room first.");
      if (!mentionsHq(text) && _action === "mention") return;
      const prompt = mentionsHq(text) ? text : `@HQ ${text}`;
      if (me.isKid) {
        emitter.patch({
          kidPrompts: [...state.kidPrompts, { id: uid(), userId: me.id, roomId, body: prompt, createdAt: now().toISOString() }],
        });
      }
      if (!emitter.get().hqRoomIds.includes(roomId)) {
        emitter.patch({ messages: [...emitter.get().messages, hqMessage(roomId, HQ_NOT_IN_ROOM, now())] });
        return;
      }
      const spent = emitter.get().usage?.spentUsd ?? 0;
      if (!capAllowsCall(spent)) {
        const already = emitter.get().messages.some((message) => message.roomId === roomId && message.body === HQ_PAUSE_MESSAGE);
        emitter.patch({
          messages: already ? emitter.get().messages : [...emitter.get().messages, hqMessage(roomId, HQ_PAUSE_MESSAGE, now())],
        });
        return;
      }
      const intent = hqIntent(prompt);
      const answer = answerHq(intent === "catchup" ? "summarize" : intent === "joke" ? "joke" : intent === "trivia" ? "trivia" : intent === "plan" ? "plan" : "mention", prompt, emitter.get(), now());
      const cost = costUsd(2000, 0, 400);
      const extras: Partial<AppState> = {
        messages: [...emitter.get().messages, hqMessage(roomId, answer.reply, now())],
        game: answer.game,
        usage: emitter.get().usage
          ? { ...emitter.get().usage!, spentUsd: Math.round((spent + cost) * 1_000_000) / 1_000_000, calls: emitter.get().usage!.calls + 1 }
          : null,
      };
      if (intent === "plan") {
        const planId = uid();
        const plan: PlanCard = { id: planId, roomId, title: "Family plan", createdAt: now().toISOString() };
        const items: PlanItem[] = answer.proposals.map((proposal, index) => ({
          id: uid(),
          planId,
          label: proposal.title,
          done: false,
          assigneeId: proposal.assigneeId,
          position: index,
        }));
        extras.plans = [...emitter.get().plans, plan];
        extras.planItems = [...emitter.get().planItems, ...items];
        const named = answer.proposals.filter((proposal) => proposal.assigneeId);
        if (named.length) {
          extras.tasks = [
            ...emitter.get().tasks,
            ...named.map((proposal, index) => ({
              id: uid(),
              title: proposal.title,
              details: proposal.details,
              status: "todo" as const,
              assigneeId: proposal.assigneeId,
              dueOn: proposal.dueOn,
              position: index,
              createdBy: me.id,
              createdAt: now().toISOString(),
            })),
          ];
        }
      }
      if (intent === "reminder") {
        const due = parseReminderDue(prompt, now());
        if (due) {
          const reminder: ReminderItem = { id: uid(), roomId, body: prompt.replace(/@hq/gi, "").trim(), dueAt: due.toISOString(), firedAt: null };
          extras.reminders = [...emitter.get().reminders, reminder];
          extras.messages = [...(extras.messages as Message[]), hqMessage(roomId, `I'll remind this room at ${due.toLocaleString()}.`, now())];
        }
      }
      emitter.patch(extras);
    },
    async confirmProposal(id) {
      const proposal = emitter.get().proposals.find((item) => item.id === id);
      if (!proposal) return;
      await store.addTask({
        title: proposal.title,
        details: proposal.details,
        assigneeId: proposal.assigneeId,
        dueOn: proposal.dueOn,
      });
      emitter.patch({
        proposals: emitter.get().proposals.filter((item) => item.id !== id),
        notice: `Added “${proposal.title}” to the board.`,
      });
    },
    dismissProposal(id) {
      emitter.patch({ proposals: emitter.get().proposals.filter((item) => item.id !== id) });
    },
    dismissGame() {
      emitter.patch({ game: null });
    },
    async searchGifs(query) {
      const needle = query.trim().toLowerCase();
      return DEMO_GIFS.filter((gif) => !needle || gif.label.toLowerCase().includes(needle) || gif.id.includes(needle)).map(
        (gif): GifHit => ({
          id: gif.id,
          preview: `demo:${gif.id}`,
          url: `demo:${gif.id}`,
          alt: gif.label,
        }),
      );
    },
    dismissToast(id) {
      emitter.patch({ toasts: emitter.get().toasts.filter((item) => item.id !== id) });
    },
    clearError() {
      emitter.patch({ error: null, notice: null });
    },
    async enablePush() {
      return "Push alerts turn on after the live porch is connected. You can still add Wilcoxson HQ to your home screen.";
    },
    previewCap(on) {
      const state = emitter.get();
      if (state.me?.role !== "owner" || !state.usage) return;
      emitter.patch({ usage: { ...state.usage, spentUsd: on ? MONTHLY_CAP_USD : 0.42 } });
    },
    retentionPreview() {
      const at = now();
      return {
        messages: archiveMessages.filter((message) => isPastRetention(message.createdAt, at)).length,
        tasks: archiveTasks.filter((item) => isPastRetention(item.createdAt, at)).length,
        media: archiveMessages.filter((message) => message.mediaUrl && isPastRetention(message.createdAt, at)).length,
      };
    },
    async setMemberPassword(_userId, password) {
      const me = requireMe();
      if (me.role !== "owner") throw new Error("Only the owner can set a password.");
      const parsed = validatePassword(password);
      if (!parsed.ok) throw new Error(parsed.reason);
      emitter.patch({ notice: "In the live app, that new password would be saved." });
    },
    async setHqInRoom(roomId, present) {
      const me = requireMe();
      const check = canToggleHq(me);
      if (!check.ok) throw new Error(check.reason);
      const ids = emitter.get().hqRoomIds.filter((id) => id !== roomId);
      emitter.patch({ hqRoomIds: present ? [...ids, roomId] : ids, notice: present ? "HQ is back in this room." : "HQ left this room." });
    },
    async setKidFlag(userId, isKid) {
      const me = requireMe();
      const target = emitter.get().profiles.find((profile) => profile.id === userId) ?? null;
      const check = canSetKidFlag(me, target);
      if (!check.ok) throw new Error(check.reason);
      emitter.patch({
        profiles: emitter.get().profiles.map((profile) => (profile.id === userId ? { ...profile, isKid } : profile)),
        notice: isKid ? "That account is now a kid account." : "That account is an adult account again.",
      });
    },
    async togglePlanItem(itemId, done) {
      requireMe();
      emitter.patch({ planItems: emitter.get().planItems.map((item) => (item.id === itemId ? { ...item, done } : item)) });
    },
    async dismissCatchup() {
      emitter.patch({ catchup: null });
    },
  };

  function replaceProfile(next: Profile) {
    emitter.patch({
      me: next,
      profiles: emitter.get().profiles.map((profile) => (profile.id === next.id ? next : profile)),
    });
  }

  return store;
}

function person(
  id: string,
  username: string,
  displayName: string,
  color: string,
  role: Profile["role"],
  theme: ThemeName,
  recoveryEmail: string | null,
  isKid = false,
): Profile {
  return { id, username, displayName, color, avatarUrl: null, recoveryEmail, role, theme, removedAt: null, isKid };
}

function msg(
  n: number,
  roomId: string,
  senderId: string,
  body: string,
  kind: Message["kind"],
  replyTo: string | null,
  createdAt: string,
  mediaUrl: string | null = null,
): Message {
  return {
    id: messageId(n),
    roomId,
    senderId,
    body,
    kind,
    replyTo,
    mediaUrl: kind === "photo" || kind === "voice" ? mediaUrl : null,
    gifUrl: null,
    createdAt,
  };
}

function task(
  n: number,
  title: string,
  assigneeId: string,
  status: TaskStatus,
  dueOn: string | null,
  position: number,
  createdBy: string,
  createdAt: string,
): Task {
  return { id: taskId(n), title, details: "", status, assigneeId, dueOn, position, createdBy, createdAt };
}

function hqMessage(roomId: string, body: string, at: Date): Message {
  return {
    id: uid(),
    roomId,
    senderId: HQ_PROFILE_ID,
    body,
    kind: "text",
    replyTo: null,
    mediaUrl: null,
    gifUrl: null,
    createdAt: at.toISOString(),
  };
}

function unreadFor(messages: Message[], lastRead: Record<string, string>, me: string) {
  const unread: Record<string, number> = {};
  for (const message of messages) {
    if (message.senderId === me) continue;
    const seen = lastRead[message.roomId];
    if (seen && new Date(message.createdAt).getTime() <= new Date(seen).getTime()) continue;
    unread[message.roomId] = (unread[message.roomId] ?? 0) + 1;
  }
  return unread;
}

function answerHq(
  action: HqAction,
  text: string,
  state: AppState,
  at: Date,
): { reply: string; proposals: Proposal[]; game: GameCard } {
  const roomId = state.activeRoomId;
  if (action === "joke") {
    return { reply: jokes[at.getUTCDate() % jokes.length], proposals: [], game: null };
  }
  if (action === "trivia") {
    const card = trivia[at.getUTCDate() % trivia.length];
    return { reply: card.prompt, proposals: [], game: { type: "trivia", prompt: card.prompt, answer: card.answer } };
  }
  if (action === "summarize") {
    const seen = roomId ? state.lastRead[roomId] : undefined;
    const missed = state.messages.filter((message) => {
      if (message.roomId !== roomId) return false;
      if (!seen) return true;
      return new Date(message.createdAt).getTime() > new Date(seen).getTime();
    });
    const reply = missed.length
      ? `Here's what you missed:\n${missed
          .slice(-6)
          .map((message) => `• ${nameOf(state, message.senderId)}: ${snippet(message)}`)
          .join("\n")}`
      : "You're caught up in this room. The porch is quiet.";
    return { reply, proposals: [], game: null };
  }
  if (action === "plan") {
    return {
      reply: "Saturday reunion plan: chairs and salad with June, ice with Priya, map pin from Ben, eat at 6. I'll put the leftovers on the board if you confirm them.",
      proposals: [
        proposal("Set the table for 6", "Reunion dinner", june, dayOffset(at, 4)),
        proposal("Print the directions", "So nobody hunts for the pin in the car", ben, dayOffset(at, 3)),
      ],
      game: null,
    };
  }
  if (action === "tasks") {
    return {
      reply: "I pulled a few chores out of the chat. Nothing is on the board until someone confirms.",
      proposals: [
        proposal("Bring six folding chairs", "June already claimed them", june, dayOffset(at, 4)),
        proposal("Grab a bag of ice", "Priya is driving past the store", priya, dayOffset(at, 4)),
      ],
      game: null,
    };
  }
  const hint = text.replace(/@hq/gi, "").trim();
  return {
    reply: hint
      ? `Got it. ${hint.length > 80 ? `${hint.slice(0, 80)}…` : hint} I can turn that into tasks, or tell you what you missed.`
      : "I'm here. Ask me what you missed, or tell me to make tasks from this room.",
    proposals: [],
    game: null,
  };
}

function proposal(title: string, details: string, assigneeId: string, dueOn: string): Proposal {
  return { id: uid(), title, details, assigneeId, dueOn };
}

function nameOf(state: AppState, id: string) {
  return state.profiles.find((profile) => profile.id === id)?.displayName ?? "Someone";
}

function snippet(message: Message) {
  if (message.kind === "shout") return message.body;
  if (message.kind === "sticker") return "sent a sticker";
  if (message.kind === "photo") return "sent a photo";
  if (message.kind === "voice") return "sent a voice note";
  if (message.kind === "gif") return "sent a GIF";
  return message.body;
}

async function fileToDataUrl(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const mime = file.type || "application/octet-stream";
  return `data:${mime};base64,${btoa(binary)}`;
}
