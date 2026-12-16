import { playSend } from "../lib/sound";
import { Icon } from "./icon";
import { RoomForm } from "./roomForm";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  HQ_PROFILE_ID,
  REACTION_EMOJIS,
  STICKER_IDS,
  isDisplayableMediaUrl,
} from "../../supabase/functions/_shared/policy";
import { formatDay, formatTime, roomLabel, snippet } from "../lib/format";
import type { Message, Profile } from "../store/types";
import { Avatar, DemoGif, Sticker } from "./bits";
import { useAppState, useStore } from "./useStore";

export function Chat() {
  const state = useAppState();
  const store = useStore();
  const room = state.rooms.find((item) => item.id === state.activeRoomId) ?? state.rooms[0];
  const scroller = useRef<HTMLDivElement>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [shout, setShout] = useState(false);
  const [text, setText] = useState("");
  const [panel, setPanel] = useState<"stickers" | "gifs" | null>(null);
  const [hqOpen, setHqOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messages = state.messages.filter((message) => message.roomId === room?.id);
  // Keep the newest message visible as photos load and the composer changes height.
  useLayoutEffect(() => {
    const view = scroller.current;
    const content = view?.firstElementChild;
    if (!view || !content) return;
    let pinned = true;
    let lastTop = view.scrollTop;
    const follow = () => {
      if (!pinned) return;
      view.scrollTop = view.scrollHeight;
      lastTop = view.scrollTop;
    };
    const remember = () => {
      // A queued scroll event may arrive after a photo expands the timeline.
      // Only unpin when the reader actually moves away from the newest message.
      const top = view.scrollTop;
      if (view.scrollHeight - view.clientHeight - top < 32) pinned = true;
      else if (top < lastTop) pinned = false;
      lastTop = top;
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(view);
    observer.observe(content);
    view.addEventListener("scroll", remember);
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", remember);
    };
  }, [messages.length, room?.id]);
  if (!room) return <p className="empty">No rooms yet.</p>;
  const name = roomLabel(room, state.profiles, state.me?.id);
  const members = state.profiles.filter((p) => !p.removedAt && p.role !== "hq");
  const present = members.filter((p) => state.onlineIds.includes(p.id));
  const typing = state.typing.filter((item) => item.roomId === room.id);
  const reply = messages.find((message) => message.id === replyTo);

  async function send(
    kind: Message["kind"] = shout ? "shout" : "text",
    body = text,
    extra?: { gifUrl?: string; file?: File },
  ) {
    setError(null);
    try {
      await store.sendMessage({ roomId: room.id, body, kind, replyTo, gifUrl: extra?.gifUrl, file: extra?.file });
      playSend();
      setText("");
      setReplyTo(null);
      setShout(false);
      setPanel(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Try again.");
    }
  }

  return (
    <section className="chat">
      <header className="chat-head">
        <div>
          <h1>{name}</h1>
          <p>
            {typing.length
              ? `${nameOf(state.profiles, typing[0].userId)} is typing…`
              : room.kind === "dm"
                ? "Direct message"
                : room.kind === "family"
                  ? members.length + " members · " + present.length + " online"
                  : "Group chat"}
          </p>
        </div>
        <div className="head-side">
          {room.kind === "family" && (
            <a className="faces" href="#/people" aria-label="View family">
              {members.slice(0, 4).map((p) => (
                <Avatar key={p.id} profile={p} size={30} />
              ))}
            </a>
          )}
          <button className="btn hq-button" type="button" onClick={() => setHqOpen(true)}>
            <Icon name="sparkle" size={18} />
            Ask HQ
          </button>
        </div>
        <div className="tools">
          {state.me && !state.me.isKid ? (
            <button className="btn" type="button" onClick={() => void store.setHqInRoom(room.id, !state.hqRoomIds.includes(room.id))}>
              {state.hqRoomIds.includes(room.id) ? "Remove HQ" : "Add HQ"}
            </button>
          ) : null}
          <button className="btn" type="button" onClick={() => setHqOpen(true)}>HQ</button>
        </div>
      </header>
      <div className="chips" role="group" aria-label="Rooms">
        <RoomForm inputId="mobile-room" />
        {state.rooms.map((item) => (
          <button
            key={item.id}
            className={item.id === room.id ? "chip on" : "chip"}
            type="button"
            onClick={() => {
              store.setActiveRoom(item.id);
              location.hash = `#/chat/${item.id}`;
            }}
          >
            {roomLabel(item, state.profiles, state.me?.id)}
            {state.unread[item.id] ? <span className="count">{state.unread[item.id]}</span> : null}
          </button>
        ))}
      </div>
      <div className="thread" ref={scroller}>
        <div className="timeline">
          {messages.map((message, index) => {
            const previous = messages[index - 1];
            const showDay = !previous || formatDay(previous.createdAt) !== formatDay(message.createdAt);
            const next = messages[index + 1];
            const tail =
              !next || next.senderId !== message.senderId || formatDay(next.createdAt) !== formatDay(message.createdAt);
            const sender = state.profiles.find((profile) => profile.id === message.senderId);
            return (
              <div key={message.id} className="msg-in">
                {showDay ? <p className="day">{formatDay(message.createdAt)}</p> : null}
                <MessageView
                  tail={tail}
                  message={message}
                  sender={sender}
                  mine={message.senderId === state.me?.id}
                  onReply={() => setReplyTo(message.id)}
                />
              </div>
            );
          })}
          {!messages.length ? <p className="empty">This room is quiet. Say hello.</p> : null}
        </div>
        {messages.map((message, index) => {
          const previous = messages[index - 1];
          const showDay = !previous || formatDay(previous.createdAt) !== formatDay(message.createdAt);
          const sender = state.profiles.find((profile) => profile.id === message.senderId);
          const next = messages[index + 1];
          const tail = !next || next.senderId !== message.senderId || formatDay(next.createdAt) !== formatDay(message.createdAt);
          return (
            <div key={message.id} className="msg-in">
              {showDay ? <p className="day">{formatDay(message.createdAt)}</p> : null}
              <MessageView message={message} sender={sender} mine={message.senderId === state.me?.id} tail={tail} onReply={() => setReplyTo(message.id)} />
            </div>
          );
        })}
        {!messages.length ? <p className="empty">This room is quiet. Say hello.</p> : null}
        {state.reminders.filter((reminder) => reminder.roomId === room.id && !reminder.firedAt).map((reminder) => (
          <p className="notice" key={reminder.id}>Reminder set for {new Date(reminder.dueAt).toLocaleString()}: {reminder.body}</p>
        ))}
        {state.plans.filter((plan) => plan.roomId === room.id).map((plan) => (
          <article className="card plan-card" key={plan.id}>
            <h3>{plan.title}</h3>
            {state.planItems.filter((item) => item.planId === plan.id).sort((a, b) => a.position - b.position).map((item) => (
              <label key={item.id}>
                <input type="checkbox" checked={item.done} onChange={(event) => void store.togglePlanItem(item.id, event.target.checked)} />
                <span>{item.label}</span>
              </label>
            ))}
          </article>
        ))}
      </div>
      {reply ? (
        <p className="replying">
          Replying to {snippet(reply)}{" "}
          <button type="button" onClick={() => setReplyTo(null)}>
            Cancel
          </button>
        </p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      {panel === "stickers" ? (
        <div className="picker" role="listbox" aria-label="Stickers">
          {STICKER_IDS.map((id) => (
            <button key={id} type="button" onClick={() => void send("sticker", id)}>
              <Sticker id={id} />
            </button>
          ))}
        </div>
      ) : null}
      {panel === "gifs" ? <GifPicker onPick={(url) => void send("gif", "", { gifUrl: url })} /> : null}
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label className="sr" htmlFor="composer">
          Message
        </label>
        <textarea
          id="composer"
          rows={shout ? 2 : 1}
          value={text}
          placeholder={shout ? "Shout it" : "Message " + name + "…"}
          onChange={(event) => {
            setText(event.target.value);
            store.setTyping(room.id, event.target.value.length > 0);
          }}
        />
        <div className="tools">
          <button
            className={shout ? "btn on" : "btn"}
            type="button"
            onClick={() => setShout((value) => !value)}
            aria-pressed={shout}
            title="Shout"
            aria-label="Shout"
          >
            <Icon name="shout" size={20} />
            <span>Shout</span>
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => setPanel(panel === "stickers" ? null : "stickers")}
            aria-pressed={panel === "stickers"}
            title="Stickers"
            aria-label="Stickers"
          >
            <Icon name="sticker" size={20} />
            <span>Stickers</span>
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => setPanel(panel === "gifs" ? null : "gifs")}
            aria-pressed={panel === "gifs"}
            title="GIFs"
          >
            <b>GIF</b>
          </button>
          <label className="btn" title="Photo">
            <Icon name="photo" size={20} />
            <span>Photo</span>
            <input
              aria-label="Photo"
              className="sr"
              type="file"
              accept="image/*"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void send("photo", "", { file });
                event.target.value = "";
              }}
            />
          </label>
          <VoiceButton onFile={(file) => void send("voice", "", { file })} />
          <button className="btn primary" type="submit" title="Send" aria-label="Send">
            <Icon name="send" size={20} />
            <span>Send</span>
          </button>
        </div>
      </form>
      {hqOpen ? <HqSheet onClose={() => setHqOpen(false)} /> : null}
    </section>
  );
}

function MessageView({
  message,
  sender,
  mine,
  tail,
  onReply,
}: {
  message: Message;
  sender?: Profile;
  mine: boolean;
  tail: boolean;
  onReply: () => void;
}) {
  const store = useStore();
  const state = useAppState();
  const [reacting, setReacting] = useState(false);
  const reply = state.messages.find((item) => item.id === message.replyTo);
  const grouped = state.reactions.filter((item) => item.messageId === message.id);
  const mediaOk = isDisplayableMediaUrl(message.mediaUrl) || isDisplayableMediaUrl(message.gifUrl);
  return (
    <div className={mine ? "message own" : "message"}>
      {!mine && sender && <Avatar profile={sender} online={state.onlineIds.includes(sender.id)} size={36} />}
      <div className="message-body">
        <header>
          <strong>{mine ? "You" : (sender?.displayName ?? "Someone")}</strong>
          <time>{formatTime(message.createdAt)}</time>
        </header>
        <article
          className={
            (mine ? "bubble mine" : sender?.role === "hq" ? "bubble hq" : "bubble") + (tail ? " tail" : " grouped")
          }
        >
          {reply ? <p className="quote">{snippet(reply)}</p> : null}
          {message.kind === "shout" ? <p className="shout">{message.body}</p> : null}
          {message.kind === "sticker" ? <Sticker id={message.body} /> : null}
          {message.kind === "gif" && message.gifUrl?.startsWith("demo:") ? <DemoGif id={message.gifUrl} /> : null}
          {message.kind === "gif" && message.gifUrl && !message.gifUrl.startsWith("demo:") && mediaOk ? (
            <img src={message.gifUrl} alt="GIF" />
          ) : null}
          {message.kind === "photo" && message.mediaUrl && mediaOk ? (
            <img src={message.mediaUrl} alt="Shared photo" />
          ) : null}
          {message.kind === "voice" && message.mediaUrl && mediaOk ? <audio controls src={message.mediaUrl} /> : null}
          {message.kind === "text" || message.kind === "system" ? <p>{message.body}</p> : null}
          <footer>
            <button type="button" onClick={onReply} title="Reply" aria-label="Reply">
              <Icon name="reply" size={16} />
              <span>Reply</span>
            </button>
            <button type="button" onClick={() => setReacting((value) => !value)} title="React" aria-label="React">
              <Icon name="smile" size={16} />
              <span>React</span>
            </button>
            {mine ? (
              <button
                type="button"
                onClick={() => void store.deleteMessage(message.id)}
                title="Delete"
                aria-label="Delete"
              >
                <Icon name="trash" size={16} />
                <span>Delete</span>
              </button>
            ) : null}
          </footer>
          {reacting ? (
            <div className="reacts">
              {REACTION_EMOJIS.map((emoji) => (
                <button key={emoji} type="button" onClick={() => void store.toggleReaction(message.id, emoji)}>
                  {emoji}
                </button>
              ))}
            </div>
          ) : null}
          {grouped.length ? (
            <p className="react-counts">
              {countEmojis(grouped).map(([emoji, count]) => (
                <span key={emoji}>
                  {emoji} {count}
                </span>
              ))}
            </p>
          ) : null}
        </article>
      </div>
    </div>
  );
}

function countEmojis(rows: { emoji: string }[]) {
  const map = new Map<string, number>();
  for (const row of rows) map.set(row.emoji, (map.get(row.emoji) ?? 0) + 1);
  return [...map.entries()];
}

function GifPicker({ onPick }: { onPick: (url: string) => void }) {
  const store = useStore();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ id: string; url: string; preview: string; alt: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void store
      .searchGifs("")
      .then(setHits)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "GIFs unavailable"));
  }, [store]);
  return (
    <div className="picker">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void store
            .searchGifs(query)
            .then(setHits)
            .catch((err: unknown) => setError(err instanceof Error ? err.message : "Try again."));
        }}
      >
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search GIFs"
          aria-label="Search GIFs"
        />
        <button className="btn" type="submit">
          Search
        </button>
      </form>
      {error ? <p className="error">{error}</p> : null}
      <div className="gif-grid">
        {hits.map((hit) => (
          <button key={hit.id} type="button" onClick={() => onPick(hit.url)}>
            {hit.url.startsWith("demo:") ? <DemoGif id={hit.url} /> : <img src={hit.preview} alt={hit.alt} />}
          </button>
        ))}
      </div>
    </div>
  );
}

function VoiceButton({ onFile }: { onFile: (file: File) => void }) {
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  async function toggle() {
    if (recorder.current && recorder.current.state === "recording") {
      recorder.current.stop();
      setRecording(false);
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
    const media = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    media.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    media.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      onFile(new File(chunks, "note", { type: mime }));
    };
    media.start();
    recorder.current = media;
    setRecording(true);
  }
  return (
    <button
      className={recording ? "btn on" : "btn"}
      type="button"
      onClick={() => void toggle()}
      title={recording ? "Stop recording" : "Voice"}
      aria-label={recording ? "Stop recording" : "Voice"}
    >
      <Icon name={recording ? "stop" : "voice"} />
      <span>{recording ? "Stop" : "Voice"}</span>
    </button>
  );
}

function HqSheet({ onClose }: { onClose: () => void }) {
  const state = useAppState();
  const store = useStore();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  const latestHq = [...state.messages]
    .reverse()
    .find((message) => message.senderId === HQ_PROFILE_ID && message.roomId === state.activeRoomId);
  async function ask(action: "summarize" | "tasks" | "plan" | "joke" | "trivia" | "ask", value = text) {
  const latestHq = [...state.messages].reverse().find((message) => message.senderId === HQ_PROFILE_ID && message.roomId === state.activeRoomId);
  async function ask(phrase: string) {
    const roomId = state.activeRoomId;
    if (!roomId) return;
    setError(null);
    const body = /@hq\b/i.test(phrase) ? phrase : `@HQ ${phrase}`;
    try {
      await store.sendMessage({ roomId, body, kind: "text" });
      setText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "HQ is quiet right now.");
    }
  }
  return (
    <div className="sheet" role="dialog" aria-label="HQ">
      <header>
        <h2>
          <Icon name="sparkle" /> Ask HQ
        </h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </header>
      <p>
        HQ can read every room, including direct messages, so it can help the whole family. Mention @HQ in chat too.
      </p>
      {latestHq ? <p className="hq-says">{latestHq.body}</p> : null}
      {state.usage && state.me?.role === "owner" ? <UsageMeter /> : null}
      <div className="tools">
        <button className="btn" type="button" onClick={() => void ask("summarize")}>
          What did I miss?
        </button>
        <button className="btn" type="button" onClick={() => void ask("tasks")}>
          Make tasks
        </button>
        <button className="btn" type="button" onClick={() => void ask("plan")}>
          Plan something
        </button>
        <button className="btn" type="button" onClick={() => void ask("joke")}>
          Joke
        </button>
        <button className="btn" type="button" onClick={() => void ask("trivia")}>
          Trivia
        </button>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void ask("ask");
        }}
      >
        <label className="sr" htmlFor="ask-hq">
          Ask HQ
        </label>
      <p>HQ answers only when you write @HQ. It reads the rooms it has joined. An adult can remove it from a room.</p>
      {latestHq ? <p className="hq-says">{latestHq.body}</p> : null}
      {state.usage && state.me?.role === "owner" ? <UsageMeter /> : null}
      <div className="tools">
        <button className="btn" type="button" onClick={() => void ask("@HQ what did I miss")}>What did I miss?</button>
        <button className="btn" type="button" onClick={() => void ask("@HQ plan Saturday dinner")}>Plan something</button>
        <button className="btn" type="button" onClick={() => void ask("@HQ tell a joke")}>Joke</button>
        <button className="btn" type="button" onClick={() => void ask("@HQ trivia")}>Trivia</button>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); void ask(text); }}>
        <label className="sr" htmlFor="ask-hq">Ask HQ</label>
        <input id="ask-hq" value={text} onChange={(event) => setText(event.target.value)} placeholder="Ask HQ" />
        <button className="btn primary" type="submit">
          Ask
        </button>
      </form>
      {error ? <p className="error">{error}</p> : null}
      {state.game ? (
        <article className="card">
          <p>{state.game.prompt}</p>
          {reveal ? (
            <p>
              <strong>Answer:</strong> {state.game.answer}
            </p>
          ) : (
            <button className="btn" type="button" onClick={() => setReveal(true)}>
              Reveal answer
            </button>
          )}
          <button className="btn" type="button" onClick={() => store.dismissGame()}>
            Dismiss
          </button>
        </article>
      ) : null}
      {state.proposals.map((proposal) => (
        <article className="card" key={proposal.id}>
          <h3>{proposal.title}</h3>
          <p>{proposal.details}</p>
          <button className="btn primary" type="button" onClick={() => void store.confirmProposal(proposal.id)}>
            Confirm task
          </button>
          <button className="btn" type="button" onClick={() => store.dismissProposal(proposal.id)}>
            Dismiss
          </button>
        </article>
      ))}
    </div>
  );
}

function UsageMeter() {
  const usage = useAppState().usage;
  if (!usage) return null;
  const pct = Math.min(100, (usage.spentUsd / usage.capUsd) * 100);
  return (
    <p className="usage">
      This month{" "}
      {usage.spentUsd < 0.01 && usage.spentUsd > 0 ? `$${usage.spentUsd.toFixed(4)}` : `$${usage.spentUsd.toFixed(2)}`}{" "}
      of ${usage.capUsd.toFixed(0)} · {usage.calls} calls
      <span className="bar">
        <span style={{ width: `${pct}%` }} />
      </span>
    </p>
  );
}

function nameOf(profiles: Profile[], id: string) {
  return profiles.find((profile) => profile.id === id)?.displayName ?? "Someone";
}
