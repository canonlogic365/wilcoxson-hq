import { FunctionsHttpError, createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppConfig } from "../config";
import { snippet, uid } from "../lib/format";
import { normalizeTheme } from "../lib/theme";
import {
  HQ_PROFILE_ID,
  MONTHLY_CAP_USD,
  isAllowedGifUrl,
  isPastRetention,
  mentionsHq,
  awayLongEnough,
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
  HubStore,
  Invite,
  Message,
  MessageKind,
  NewAccount,
  Profile,
  Room,
  Task,
  TaskStatus,
  Usage,
} from "./types";

type Row = Record<string, unknown>;

export function createLiveStore(config: AppConfig): HubStore {
  const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
  });
  const mediaPaths = new Map<string, string>();
  const avatarPaths = new Map<string, string>();
  let lobby: ReturnType<SupabaseClient["channel"]> | null = null;
  let roomChannel: ReturnType<SupabaseClient["channel"]> | null = null;
  let dataChannel: ReturnType<SupabaseClient["channel"]> | null = null;

  const emitter = createEmitter<AppState>({
    ready: false,
    mode: "live",
    me: null,
    needsOwner: false,
    passwordRecovery: false,
    profiles: [],
    rooms: [],
    messages: [],
    reactions: [],
    tasks: [],
    invites: [],
    typing: [],
    onlineIds: [HQ_PROFILE_ID],
    activeRoomId: null,
    proposals: [],
    game: null,
    usage: null,
    toasts: [],
    unread: {},
    lastRead: {},
    error: null,
    notice: null,
    burst: 0,
    demoReason: null,
    hqRoomIds: [],
    plans: [],
    planItems: [],
    reminders: [],
    catchup: null,
    kidPrompts: [],
  });

  supabase.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") emitter.patch({ passwordRecovery: true, ready: true });
  });

  void boot();

  async function boot() {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) await load();
      else {
        const status = await invoke<{ needsOwner: boolean }>("status", {});
        emitter.patch({ ready: true, needsOwner: Boolean(status.needsOwner), me: null });
      }
    } catch (error) {
      emitter.patch({
        ready: true,
        error: error instanceof Error ? error.message : "The porch could not be opened.",
      });
    }
  }

  async function invoke<T>(name: string, body: unknown): Promise<T> {
    const { data, error } = await supabase.functions.invoke(name, { body: (body ?? {}) as Record<string, unknown> });
    if (error) throw new Error(await functionMessage(error));
    return data as T;
  }

  async function load() {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) throw new Error("Sign in again.");
    const [profilesRes, roomsRes, membersRes, messagesRes, reactionsRes, tasksRes, invitesRes] = await Promise.all([
      supabase.from("profiles").select("*"),
      supabase.from("rooms").select("*").order("created_at", { ascending: true }),
      supabase.from("room_members").select("*"),
      supabase.from("messages").select("*").order("created_at", { ascending: true }).limit(400),
      supabase.from("reactions").select("*"),
      supabase.from("tasks").select("*").order("position", { ascending: true }),
      supabase.from("invites").select("id, expires_at, used_at, used_by").order("created_at", { ascending: false }),
    ]);
    for (const result of [profilesRes, roomsRes, membersRes, messagesRes, reactionsRes, tasksRes, invitesRes]) {
      if (result.error) throw new Error("The database still needs the SQL from SETUP.md.");
    }
    const profiles = await Promise.all((profilesRes.data ?? []).map((row) => mapProfile(row as Row)));
    const lastSeen = (profilesRes.data ?? []).find((row) => (row as Row).id === userData.user.id) as Row | undefined;
    const me = profiles.find((profile) => profile.id === userData.user.id) ?? null;
    if (!me || me.removedAt) {
      await supabase.auth.signOut();
      throw new Error("This account is not on the porch.");
    }
    const rooms = (roomsRes.data ?? []).map((row) => mapRoom(row as Row));
    const messages = await Promise.all((messagesRes.data ?? []).map((row) => mapMessage(row as Row)));
    const lastRead: Record<string, string> = {};
    for (const row of membersRes.data ?? []) {
      const record = row as Row;
      if (record.user_id === me.id) lastRead[String(record.room_id)] = String(record.last_read_at);
    }
    const familyRoom = rooms.find((room) => room.kind === "family");
    const active = emitter.get().activeRoomId && rooms.some((room) => room.id === emitter.get().activeRoomId)
      ? emitter.get().activeRoomId
      : familyRoom?.id ?? rooms[0]?.id ?? null;
    let usage: Usage | null = null;
    if (me.role === "owner") {
      const usageRes = await supabase.rpc("my_hq_usage");
      if (!usageRes.error && usageRes.data) usage = mapUsage(usageRes.data as Row);
    }
    const [plansRes, itemsRes, remindersRes, hqMembersRes] = await Promise.all([
      supabase.from("plan_cards").select("*"),
      supabase.from("plan_items").select("*"),
      supabase.from("reminders").select("*"),
      supabase.from("room_members").select("room_id").eq("user_id", HQ_PROFILE_ID),
    ]);
    let catchup = null as AppState["catchup"];
    if (me && awayLongEnough(typeof lastSeen?.last_seen_at === "string" ? lastSeen.last_seen_at : null, new Date())) {
      try {
        const result = await invoke<{ catchup: { id: string; summary: string; created_at: string } | null }>("hq-catchup", {});
        if (result.catchup) catchup = { id: result.catchup.id, summary: result.catchup.summary, createdAt: result.catchup.created_at };
      } catch {
        catchup = null;
      }
    }
    if (me) await supabase.from("profiles").update({ last_seen_at: new Date().toISOString() }).eq("id", me.id);
    let kidPrompts: AppState["kidPrompts"] = [];
    if (me && !me.isKid) {
      const prompts = await supabase.from("hq_prompts").select("*").eq("is_kid", true).order("created_at", { ascending: false }).limit(30);
      kidPrompts = (prompts.data ?? []).map((row) => mapPrompt(row as Row));
    }
    emitter.patch({
      ready: true,
      me,
      profiles,
      rooms,
      messages,
      reactions: (reactionsRes.data ?? []).map((row) => mapReaction(row as Row)),
      tasks: (tasksRes.data ?? []).map((row) => mapTask(row as Row)),
      invites: (invitesRes.data ?? []).map((row) => mapInvite(row as Row, null)),
      lastRead,
      activeRoomId: active,
      unread: {},
      usage,
      hqRoomIds: (hqMembersRes.data ?? []).map((row) => String((row as Row).room_id)),
      plans: (plansRes.data ?? []).map((row) => mapPlan(row as Row)),
      planItems: (itemsRes.data ?? []).map((row) => mapItem(row as Row)),
      reminders: (remindersRes.data ?? []).map((row) => mapReminder(row as Row)),
      catchup,
      kidPrompts,
      needsOwner: false,
      error: null,
      onlineIds: [...new Set([HQ_PROFILE_ID])],
    });
    listen();
    if (active) await watchRoom(active);
  }

  function listen() {
    dataChannel?.unsubscribe();
    dataChannel = supabase
      .channel("hq-changes")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (payload) => {
        void mapMessage(payload.new as Row).then(incoming);
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, (payload) => {
        const id = String((payload.old as Row).id ?? "");
        emitter.patch({
          messages: emitter.get().messages.filter((message) => message.id !== id),
          reactions: emitter.get().reactions.filter((reaction) => reaction.messageId !== id),
        });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "reactions" }, () => {
        void refreshReactions();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, () => {
        void refreshTasks();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => {
        void refreshProfiles();
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "rooms" }, () => {
        void refreshRooms();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "plan_items" }, () => {
        void refreshPlans();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "plan_cards" }, () => {
        void refreshPlans();
      })
      .subscribe();

    lobby?.unsubscribe();
    const me = emitter.get().me;
    if (!me) return;
    lobby = supabase.channel("lobby", { config: { presence: { key: me.id } } });
    lobby.on("presence", { event: "sync" }, () => {
      const ids = Object.keys(lobby?.presenceState() ?? {});
      emitter.patch({ onlineIds: [...new Set([...ids, HQ_PROFILE_ID])] });
    });
    void lobby.subscribe(async (status) => {
      if (status === "SUBSCRIBED") await lobby?.track({ online: true });
    });
  }

  async function watchRoom(roomId: string) {
    roomChannel?.unsubscribe();
    const me = emitter.get().me;
    if (!me) return;
    roomChannel = supabase.channel(`room:${roomId}`, { config: { presence: { key: me.id } } });
    roomChannel.on("presence", { event: "sync" }, () => {
      const state = roomChannel?.presenceState() ?? {};
      const typing = Object.entries(state).flatMap(([userId, metas]) => {
        const rows = metas as { typing?: boolean }[];
        return rows.some((meta) => meta.typing) && userId !== me.id ? [{ roomId, userId }] : [];
      });
      emitter.patch({ typing });
    });
    void roomChannel.subscribe();
    await supabase.from("room_members").update({ last_read_at: new Date().toISOString() }).eq("room_id", roomId).eq("user_id", me.id);
  }

  function incoming(message: Message) {
    const state = emitter.get();
    if (state.messages.some((item) => item.id === message.id)) return;
    const mine = message.senderId === state.me?.id;
    const active = message.roomId === state.activeRoomId;
    const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
    const unread = { ...state.unread };
    let toasts = state.toasts;
    if (!mine && (!active || hidden)) {
      unread[message.roomId] = (unread[message.roomId] ?? 0) + 1;
      const sender = state.profiles.find((profile) => profile.id === message.senderId);
      toasts = [...toasts, { id: uid(), title: sender?.displayName ?? "Family", body: snippet(message), roomId: message.roomId }].slice(-4);
    }
    emitter.patch({
      messages: [...state.messages, message],
      unread,
      toasts,
      burst: message.kind === "shout" ? state.burst + 1 : state.burst,
    });
  }

  async function refreshReactions() {
    const { data } = await supabase.from("reactions").select("*");
    if (data) emitter.patch({ reactions: data.map((row) => mapReaction(row as Row)) });
  }
  async function refreshTasks() {
    const { data } = await supabase.from("tasks").select("*").order("position", { ascending: true });
    if (data) emitter.patch({ tasks: data.map((row) => mapTask(row as Row)) });
  }
  async function refreshProfiles() {
    const { data } = await supabase.from("profiles").select("*");
    if (!data) return;
    const profiles = await Promise.all(data.map((row) => mapProfile(row as Row)));
    const me = profiles.find((profile) => profile.id === emitter.get().me?.id) ?? emitter.get().me;
    emitter.patch({ profiles, me });
  }
  async function refreshRooms() {
    const { data } = await supabase.from("rooms").select("*").order("created_at", { ascending: true });
    if (data) emitter.patch({ rooms: data.map((row) => mapRoom(row as Row)) });
  }
  async function refreshPlans() {
    const [cards, items] = await Promise.all([
      supabase.from("plan_cards").select("*"),
      supabase.from("plan_items").select("*"),
    ]);
    emitter.patch({
      plans: (cards.data ?? []).map((row) => mapPlan(row as Row)),
      planItems: (items.data ?? []).map((row) => mapItem(row as Row)),
    });
  }

  async function signMedia(path: string, bucket: "media" | "avatars"): Promise<string | null> {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 60 * 60);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }

  async function mapProfile(row: Row): Promise<Profile> {
    const id = String(row.id);
    const avatarPath = typeof row.avatar_path === "string" ? row.avatar_path : null;
    if (avatarPath) avatarPaths.set(id, avatarPath);
    return {
      id,
      username: String(row.username ?? ""),
      displayName: String(row.display_name ?? ""),
      color: String(row.color ?? "#1f6f68"),
      avatarUrl: avatarPath ? await signMedia(avatarPath, "avatars") : null,
      recoveryEmail: typeof row.recovery_email === "string" ? row.recovery_email : null,
      role: row.role === "owner" || row.role === "hq" ? row.role : "member",
      theme: normalizeTheme(typeof row.theme === "string" ? row.theme : "dark"),
      removedAt: typeof row.removed_at === "string" ? row.removed_at : null,
      isKid: Boolean(row.is_kid),
    };
  }

  async function mapMessage(row: Row): Promise<Message> {
    const id = String(row.id);
    const mediaPath = typeof row.media_path === "string" ? row.media_path : null;
    if (mediaPath) mediaPaths.set(id, mediaPath);
    return {
      id,
      roomId: String(row.room_id),
      senderId: String(row.sender_id ?? ""),
      body: String(row.body ?? ""),
      kind: asKind(String(row.kind ?? "text")),
      replyTo: typeof row.reply_to === "string" ? row.reply_to : null,
      mediaUrl: mediaPath ? await signMedia(mediaPath, "media") : null,
      gifUrl: typeof row.gif_url === "string" ? row.gif_url : null,
      createdAt: String(row.created_at),
    };
  }

  function requireMe() {
    const me = emitter.get().me;
    if (!me) throw new Error("Sign in first.");
    return me;
  }

  async function upload(bucket: "media" | "avatars", file: File): Promise<string> {
    const me = requireMe();
    const ext = extension(file);
    const path = `${me.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (error) throw new Error("The file could not be saved.");
    return path;
  }

  const store: HubStore = {
    subscribe: emitter.subscribe,
    getSnapshot: emitter.get,
    enterDemo() {
      throw new Error("Open the site with ?demo=1 to visit the sample family.");
    },
    async signIn(username, password) {
      const session = await invoke<{ access_token: string; refresh_token: string }>("sign-in", { username, password });
      const { error } = await supabase.auth.setSession(session);
      if (error) throw new Error("Sign-in succeeded, but the session could not be saved.");
      await load();
    },
    async signOut() {
      dataChannel?.unsubscribe();
      lobby?.unsubscribe();
      roomChannel?.unsubscribe();
      await supabase.auth.signOut();
      emitter.patch({ me: null, passwordRecovery: false, messages: [], tasks: [], rooms: [], profiles: [], activeRoomId: null });
    },
    async bootstrapOwner(input) {
      const session = await invoke<{ access_token: string; refresh_token: string }>("bootstrap-owner", accountBody(input));
      const { error } = await supabase.auth.setSession(session);
      if (error) throw new Error("The owner account was created. Sign in with that username.");
      await load();
    },
    async redeemInvite(token, input) {
      const session = await invoke<{ access_token: string; refresh_token: string }>("redeem-invite", { token, ...accountBody(input) });
      const { error } = await supabase.auth.setSession(session);
      if (error) throw new Error("You joined. Sign in with that username.");
      await load();
    },
    async requestReset(username) {
      const redirectTo = `${window.location.origin}${import.meta.env.BASE_URL}`;
      const result = await invoke<{ message?: string }>("request-reset", { username, redirectTo });
      return result.message ?? "Check that inbox for a reset link.";
    },
    async completeReset(password) {
      const parsed = validatePassword(password);
      if (!parsed.ok) throw new Error(parsed.reason);
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error("The new password could not be saved.");
      emitter.patch({ passwordRecovery: false, notice: "New password saved." });
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
    },
    async sendMessage(input) {
      const me = requireMe();
      let body = input.body;
      let mediaPath: string | null = null;
      const gifUrl = input.kind === "gif" ? input.gifUrl ?? null : null;
      if ((input.kind === "photo" || input.kind === "voice") && input.file) {
        if (input.file.size > 8_000_000) throw new Error("That file is over 8 MB. Try a smaller one.");
        mediaPath = await upload("media", input.kind === "photo" ? await shrinkImage(input.file) : input.file);
        body = input.body.trim();
      }
      if (input.kind === "gif" && !isAllowedGifUrl(gifUrl)) throw new Error("Pick a GIF from the picker.");
      const checked = input.kind === "photo" || input.kind === "voice" || input.kind === "gif"
        ? { ok: true as const, body }
        : validateBody(input.kind, body);
      if (!checked.ok) throw new Error(checked.reason);
      const { data, error } = await supabase
        .from("messages")
        .insert({
          room_id: input.roomId,
          sender_id: me.id,
          body: checked.body,
          kind: input.kind,
          reply_to: input.replyTo ?? null,
          media_path: mediaPath,
          gif_url: gifUrl,
        })
        .select("*")
        .single();
      if (error || !data) throw new Error(error?.message ?? "The message could not be sent.");
      incoming(await mapMessage(data as Row));
      void invoke("dispatch-push", {}).catch(() => undefined);
      if (input.kind === "text" && mentionsHq(checked.body)) await store.askHq("mention", checked.body);
    },
    async deleteMessage(id) {
      const me = requireMe();
      const message = emitter.get().messages.find((item) => item.id === id);
      if (!message || message.senderId !== me.id) throw new Error("You can delete your own messages.");
      const path = mediaPaths.get(id);
      const { error } = await supabase.from("messages").delete().eq("id", id);
      if (error) throw new Error("The message could not be deleted.");
      if (path) await supabase.storage.from("media").remove([path]);
      emitter.patch({
        messages: emitter.get().messages.filter((item) => item.id !== id),
        reactions: emitter.get().reactions.filter((item) => item.messageId !== id),
      });
    },
    async toggleReaction(messageId, emoji) {
      const me = requireMe();
      const exists = emitter.get().reactions.some((item) => item.messageId === messageId && item.userId === me.id && item.emoji === emoji);
      const result = exists
        ? await supabase.from("reactions").delete().eq("message_id", messageId).eq("user_id", me.id).eq("emoji", emoji)
        : await supabase.from("reactions").insert({ message_id: messageId, user_id: me.id, emoji });
      if (result.error) throw new Error("That reaction could not be saved.");
      await refreshReactions();
    },
    setTyping(roomId, typing) {
      void roomChannel?.track({ typing, roomId });
    },
    setActiveRoom(roomId) {
      emitter.patch({
        activeRoomId: roomId,
        unread: { ...emitter.get().unread, [roomId]: 0 },
        lastRead: { ...emitter.get().lastRead, [roomId]: new Date().toISOString() },
      });
      void watchRoom(roomId);
    },
    async createRoom(name) {
      const parsed = validateRoomName(name);
      if (!parsed.ok) throw new Error(parsed.reason);
      const { data, error } = await supabase.rpc("create_room", { room_name: parsed.name });
      if (error || !data) throw new Error(error?.message ?? "The room could not be opened.");
      await refreshRooms();
      store.setActiveRoom(String(data));
    },
    async openDm(userId) {
      const { data, error } = await supabase.rpc("open_dm", { other_id: userId });
      if (error || !data) throw new Error(error?.message ?? "The direct message could not be opened.");
      await refreshRooms();
      store.setActiveRoom(String(data));
      return String(data);
    },
    async createInvite() {
      const { data, error } = await supabase.rpc("create_invite");
      if (error || !data) throw new Error(error?.message ?? "The invite could not be created.");
      const row = data as Row;
      const invite: Invite = {
        id: String(row.id),
        token: String(row.token),
        expiresAt: String(row.expires_at),
        usedAt: null,
        usedBy: null,
      };
      emitter.patch({ invites: [invite, ...emitter.get().invites] });
      return invite;
    },
    async removeMember(userId) {
      const { error } = await supabase.rpc("remove_member", { target: userId });
      if (error) throw new Error(error.message);
      await refreshProfiles();
      emitter.patch({ notice: "They were removed. Old messages keep their name." });
    },
    async addTask(input) {
      const me = requireMe();
      const title = validateTaskTitle(input.title);
      if (!title.ok) throw new Error(title.reason);
      const position = emitter.get().tasks.filter((task) => task.status === "todo").length;
      const { error } = await supabase.from("tasks").insert({
        title: title.title,
        details: (input.details ?? "").slice(0, 500),
        status: "todo",
        assignee_id: input.assigneeId,
        due_on: input.dueOn,
        position,
        created_by: me.id,
      });
      if (error) throw new Error("The task could not be added.");
      await refreshTasks();
    },
    async updateTask(id, patch) {
      const next: { assignee_id?: string | null; due_on?: string | null; status?: TaskStatus } = {};
      if (patch.assigneeId !== undefined) next.assignee_id = patch.assigneeId;
      if (patch.dueOn !== undefined) next.due_on = patch.dueOn;
      if (patch.status !== undefined) next.status = patch.status;
      const { error } = await supabase.from("tasks").update(next).eq("id", id);
      if (error) throw new Error("The task could not be updated.");
      await refreshTasks();
    },
    async moveTask(id, status, index) {
      const current = emitter.get().tasks.find((task) => task.id === id);
      if (!current) return;
      const moving = { ...current, status };
      const others = emitter.get().tasks.filter((task) => task.id !== id);
      const column = others.filter((task) => task.status === status).map((task) => ({ ...task }));
      const rest = others.filter((task) => task.status !== status);
      column.splice(Math.max(0, Math.min(index, column.length)), 0, moving);
      column.forEach((task, position) => {
        task.position = position;
      });
      const doneBurst = status === "done" && current.status !== "done";
      emitter.patch({ tasks: [...rest, ...column], burst: doneBurst ? emitter.get().burst + 1 : emitter.get().burst });
      const results = await Promise.all(
        column.map((task) => supabase.from("tasks").update({ status: task.status, position: task.position }).eq("id", task.id)),
      );
      if (results.some((result) => result.error)) {
        await refreshTasks();
        throw new Error("The board could not be saved.");
      }
    },
    async deleteTask(id) {
      const { error } = await supabase.from("tasks").delete().eq("id", id);
      if (error) throw new Error("The task could not be removed.");
      emitter.patch({ tasks: emitter.get().tasks.filter((task) => task.id !== id) });
    },
    async setTheme(theme) {
      const me = requireMe();
      const { error } = await supabase.from("profiles").update({ theme }).eq("id", me.id);
      if (error) throw new Error("The theme could not be saved.");
      const next = { ...me, theme };
      emitter.patch({ me: next, profiles: emitter.get().profiles.map((profile) => (profile.id === me.id ? next : profile)) });
    },
    async updateMe(patch) {
      const me = requireMe();
      const next: Record<string, unknown> = {};
      if (patch.displayName !== undefined) {
        const displayName = patch.displayName.trim().replace(/\s+/g, " ");
        if (!displayName || displayName.length > 40) throw new Error("Names can be up to 40 characters.");
        next.display_name = displayName;
      }
      if (patch.username !== undefined) {
        const parsed = validateUsername(patch.username);
        if (!parsed.ok) throw new Error(parsed.reason);
        next.username = parsed.username;
      }
      if (patch.color !== undefined) {
        if (!/^#[0-9a-f]{6}$/i.test(patch.color)) throw new Error("Pick a color from the row.");
        next.color = patch.color.toLowerCase();
      }
      if (patch.avatarFile) next.avatar_path = await upload("avatars", await shrinkImage(patch.avatarFile));
      if (Object.keys(next).length) {
        const { error } = await supabase.from("profiles").update(next).eq("id", me.id);
        if (error) throw new Error(error.message.includes("duplicate") ? "That username is taken." : "The profile could not be saved.");
      }
      if (patch.recoveryEmail !== undefined) await invoke("update-email", { email: patch.recoveryEmail });
      await refreshProfiles();
      emitter.patch({ notice: "Profile saved." });
    },
    async askHq(_action, text = "") {
      const roomId = emitter.get().activeRoomId;
      if (!roomId) throw new Error("Pick a room first.");
      if (!mentionsHq(text)) throw new Error("Mention @HQ in a message.");
      const result = await invoke<{
        paused?: boolean;
        reply: string;
        game: GameCard;
        usage: { month: string; spentUsd: number; capUsd: number; calls: number };
      }>("hq", { roomId, text });
      const { data } = await supabase.from("messages").select("*").eq("room_id", roomId).order("created_at", { ascending: false }).limit(3);
      if (data) {
        for (const row of [...data].reverse()) incoming(await mapMessage(row as Row));
      }
      await refreshPlans();
      await refreshTasks();
      emitter.patch({
        game: result.game,
        usage: result.usage
          ? { month: String(result.usage.month), spentUsd: Number(result.usage.spentUsd), capUsd: Number(result.usage.capUsd), calls: Number(result.usage.calls) }
          : emitter.get().usage,
      });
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
      emitter.patch({ proposals: emitter.get().proposals.filter((item) => item.id !== id), notice: `Added “${proposal.title}” to the board.` });
    },
    dismissProposal(id) {
      emitter.patch({ proposals: emitter.get().proposals.filter((item) => item.id !== id) });
    },
    dismissGame() {
      emitter.patch({ game: null });
    },
    async searchGifs(query) {
      const result = await invoke<{ results: GifHit[] }>("gif-search", { query });
      return result.results ?? [];
    },
    dismissToast(id) {
      emitter.patch({ toasts: emitter.get().toasts.filter((toast) => toast.id !== id) });
    },
    clearError() {
      emitter.patch({ error: null, notice: null });
    },
    async enablePush() {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        return "This browser can't show push alerts. On iPhone, add Wilcoxson HQ to the Home Screen (iOS 16.4 or newer).";
      }
      const key = await invoke<{ publicKey: string }>("push-public-key", {});
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key.publicKey).buffer as ArrayBuffer,
      });
      const json = subscription.toJSON();
      const { error } = await supabase.rpc("save_push_subscription", {
        p_endpoint: subscription.endpoint,
        p_p256dh: json.keys?.p256dh ?? "",
        p_auth: json.keys?.auth ?? "",
      });
      if (error) throw new Error("Push could not be saved for this device.");
      return "Push alerts are on for this device.";
    },
    previewCap() {
      emitter.patch({ notice: "HQ's $10 cap is counted on the server. The owner can see this month in Settings." });
    },
    retentionPreview() {
      const at = new Date();
      const messages = emitter.get().messages.filter((message) => isPastRetention(message.createdAt, at));
      return {
        messages: messages.length,
        tasks: emitter.get().tasks.filter((task) => isPastRetention(task.createdAt, at)).length,
        media: messages.filter((message) => message.mediaUrl).length,
      };
    },
    async setMemberPassword(userId, password) {
      await invoke("set-password", { userId, password });
      emitter.patch({ notice: "Password updated." });
    },
    async setHqInRoom(roomId, present) {
      const { error } = await supabase.rpc("set_hq_membership", { p_room: roomId, p_present: present });
      if (error) throw new Error(error.message);
      const ids = emitter.get().hqRoomIds.filter((id) => id !== roomId);
      emitter.patch({ hqRoomIds: present ? [...ids, roomId] : ids, notice: present ? "HQ is back in this room." : "HQ left this room." });
    },
    async setKidFlag(userId, isKid) {
      const { error } = await supabase.rpc("set_kid_flag", { p_target: userId, p_kid: isKid });
      if (error) throw new Error(error.message);
      await refreshProfiles();
    },
    async togglePlanItem(itemId, done) {
      const { error } = await supabase.from("plan_items").update({ done }).eq("id", itemId);
      if (error) throw new Error("That checklist item could not be updated.");
      emitter.patch({ planItems: emitter.get().planItems.map((item) => (item.id === itemId ? { ...item, done } : item)) });
    },
    async dismissCatchup() {
      const card = emitter.get().catchup;
      emitter.patch({ catchup: null });
      if (card) await supabase.from("hq_catchups").update({ dismissed_at: new Date().toISOString() }).eq("id", card.id);
    },
  };

  return store;
}

async function functionMessage(error: unknown): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    try {
      const payload = await error.context.json();
      if (payload && typeof payload.error === "string") return payload.error;
    } catch {
      return "Something went wrong.";
    }
  }
  if (error instanceof Error && error.message && !/Failed to send a request/i.test(error.message)) return error.message;
  return "The porch could not be reached.";
}

function mapPlan(row: Row) {
  return { id: String(row.id), roomId: String(row.room_id), title: String(row.title), createdAt: String(row.created_at) };
}
function mapItem(row: Row) {
  return {
    id: String(row.id),
    planId: String(row.plan_id),
    label: String(row.label),
    done: Boolean(row.done),
    assigneeId: typeof row.assignee_id === "string" ? row.assignee_id : null,
    position: Number(row.position ?? 0),
  };
}
function mapReminder(row: Row) {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    body: String(row.body),
    dueAt: String(row.due_at),
    firedAt: typeof row.fired_at === "string" ? row.fired_at : null,
  };
}
function mapPrompt(row: Row) {
  return { id: String(row.id), userId: String(row.user_id), roomId: String(row.room_id), body: String(row.body), createdAt: String(row.created_at) };
}

function mapRoom(row: Row): Room {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind === "family" || row.kind === "dm" ? row.kind : "group",
    dmKey: typeof row.dm_key === "string" ? row.dm_key : null,
    createdAt: String(row.created_at),
  };
}

function mapReaction(row: Row) {
  return { messageId: String(row.message_id), userId: String(row.user_id), emoji: String(row.emoji) };
}

function mapTask(row: Row): Task {
  return {
    id: String(row.id),
    title: String(row.title),
    details: String(row.details ?? ""),
    status: row.status === "doing" || row.status === "done" ? row.status : "todo",
    assigneeId: typeof row.assignee_id === "string" ? row.assignee_id : null,
    dueOn: typeof row.due_on === "string" ? row.due_on : null,
    position: Number(row.position ?? 0),
    createdBy: String(row.created_by ?? ""),
    createdAt: String(row.created_at),
  };
}

function mapInvite(row: Row, token: string | null): Invite {
  return {
    id: String(row.id),
    token,
    expiresAt: String(row.expires_at),
    usedAt: typeof row.used_at === "string" ? row.used_at : null,
    usedBy: typeof row.used_by === "string" ? row.used_by : null,
  };
}

function mapUsage(row: Row): Usage {
  return {
    month: String(row.month),
    spentUsd: Number(row.spent_usd ?? 0),
    capUsd: Number(row.cap_usd ?? MONTHLY_CAP_USD),
    calls: Number(row.calls ?? 0),
  };
}

function asKind(value: string): MessageKind {
  if (value === "shout" || value === "sticker" || value === "gif" || value === "photo" || value === "voice" || value === "system") return value;
  return "text";
}

function accountBody(input: NewAccount) {
  return {
    username: input.username,
    password: input.password,
    displayName: input.displayName ?? "",
    recoveryEmail: input.recoveryEmail ?? "",
  };
}

function extension(file: File): string {
  if (file.type.includes("png")) return "png";
  if (file.type.includes("webp")) return "webp";
  if (file.type.includes("gif")) return "gif";
  if (file.type.includes("mpeg")) return "mp3";
  if (file.type.includes("mp4")) return "m4a";
  if (file.type.includes("wav")) return "wav";
  if (file.type.includes("ogg")) return "ogg";
  if (file.type.startsWith("audio")) return "webm";
  return "jpg";
}

async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const max = 1600;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob) return file;
    return new File([blob], "photo.jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

function urlBase64ToUint8Array(value: string): Uint8Array {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((char) => char.charCodeAt(0)));
}
