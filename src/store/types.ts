export type ThemeName = "dark" | "light";
export type MessageKind = "text" | "shout" | "sticker" | "gif" | "photo" | "voice" | "system";
export type TaskStatus = "todo" | "doing" | "done";
export type HqAction = "mention" | "summarize" | "tasks" | "plan" | "joke" | "trivia" | "ask";

export type Profile = {
  id: string;
  username: string;
  displayName: string;
  color: string;
  avatarUrl: string | null;
  recoveryEmail: string | null;
  role: "owner" | "member" | "hq";
  theme: ThemeName;
  removedAt: string | null;
  isKid: boolean;
};

export type Room = {
  id: string;
  name: string;
  kind: "family" | "group" | "dm";
  dmKey: string | null;
  createdAt: string;
};

export type Message = {
  id: string;
  roomId: string;
  senderId: string;
  body: string;
  kind: MessageKind;
  replyTo: string | null;
  mediaUrl: string | null;
  gifUrl: string | null;
  createdAt: string;
};

export type Reaction = { messageId: string; userId: string; emoji: string };

export type Task = {
  id: string;
  title: string;
  details: string;
  status: TaskStatus;
  assigneeId: string | null;
  dueOn: string | null;
  position: number;
  createdBy: string;
  createdAt: string;
};

export type Invite = {
  id: string;
  token: string | null;
  expiresAt: string;
  usedAt: string | null;
  usedBy: string | null;
};

export type Proposal = {
  id: string;
  title: string;
  details: string;
  assigneeId: string | null;
  dueOn: string | null;
};

export type GameCard = { type: "trivia"; prompt: string; answer: string } | null;
export type Toast = { id: string; title: string; body: string; roomId?: string };
export type GifHit = { id: string; preview: string; url: string; alt: string };

export type Usage = { month: string; spentUsd: number; capUsd: number; calls: number };

export type PlanCard = { id: string; roomId: string; title: string; createdAt: string };
export type PlanItem = { id: string; planId: string; label: string; done: boolean; assigneeId: string | null; position: number };
export type ReminderItem = { id: string; roomId: string; body: string; dueAt: string; firedAt: string | null };
export type CatchupCard = { id: string; summary: string; createdAt: string } | null;
export type KidPrompt = { id: string; userId: string; roomId: string; body: string; createdAt: string };

export type AppState = {
  ready: boolean;
  mode: "demo" | "live";
  me: Profile | null;
  needsOwner: boolean;
  passwordRecovery: boolean;
  profiles: Profile[];
  rooms: Room[];
  messages: Message[];
  reactions: Reaction[];
  tasks: Task[];
  invites: Invite[];
  typing: { roomId: string; userId: string }[];
  onlineIds: string[];
  activeRoomId: string | null;
  proposals: Proposal[];
  game: GameCard;
  usage: Usage | null;
  toasts: Toast[];
  unread: Record<string, number>;
  lastRead: Record<string, string>;
  error: string | null;
  notice: string | null;
  burst: number;
  demoReason: string | null;
  hqRoomIds: string[];
  plans: PlanCard[];
  planItems: PlanItem[];
  reminders: ReminderItem[];
  catchup: CatchupCard;
  kidPrompts: KidPrompt[];
};

export type NewAccount = {
  username: string;
  password: string;
  displayName?: string;
  recoveryEmail?: string;
};

export type SendInput = {
  roomId: string;
  body: string;
  kind: MessageKind;
  replyTo?: string | null;
  file?: File | null;
  gifUrl?: string | null;
};

export type RetentionPreview = { messages: number; tasks: number; media: number };

export interface HubStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): AppState;
  enterDemo(): void;
  signIn(username: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  bootstrapOwner(input: NewAccount): Promise<void>;
  redeemInvite(token: string, input: NewAccount): Promise<void>;
  requestReset(username: string): Promise<string>;
  completeReset(password: string): Promise<void>;
  sendMessage(input: SendInput): Promise<void>;
  deleteMessage(id: string): Promise<void>;
  toggleReaction(messageId: string, emoji: string): Promise<void>;
  setTyping(roomId: string, typing: boolean): void;
  setActiveRoom(roomId: string): void;
  createRoom(name: string): Promise<void>;
  openDm(userId: string): Promise<string>;
  createInvite(): Promise<Invite>;
  removeMember(userId: string): Promise<void>;
  addTask(input: { title: string; details?: string; assigneeId: string | null; dueOn: string | null }): Promise<void>;
  updateTask(id: string, patch: { assigneeId?: string | null; dueOn?: string | null; status?: TaskStatus }): Promise<void>;
  moveTask(id: string, status: TaskStatus, index: number): Promise<void>;
  deleteTask(id: string): Promise<void>;
  setTheme(theme: ThemeName): Promise<void>;
  updateMe(patch: {
    displayName?: string;
    color?: string;
    username?: string;
    recoveryEmail?: string;
    avatarFile?: File | null;
  }): Promise<void>;
  askHq(action: HqAction, text?: string): Promise<void>;
  confirmProposal(id: string): Promise<void>;
  dismissProposal(id: string): void;
  dismissGame(): void;
  searchGifs(query: string): Promise<GifHit[]>;
  dismissToast(id: string): void;
  clearError(): void;
  enablePush(): Promise<string>;
  previewCap(on: boolean): void;
  retentionPreview(): RetentionPreview;
  setMemberPassword(userId: string, password: string): Promise<void>;
  setHqInRoom(roomId: string, present: boolean): Promise<void>;
  setKidFlag(userId: string, isKid: boolean): Promise<void>;
  togglePlanItem(itemId: string, done: boolean): Promise<void>;
  dismissCatchup(): Promise<void>;
}
