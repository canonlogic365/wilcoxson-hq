import { RoomForm } from "./roomForm";
import { playReceive } from "../lib/sound";
import { useEffect, useRef } from "react";
import type { Route } from "../App";
import { Icon } from "./icon";
import { roomLabel, snippet, formatDue } from "../lib/format";

import { Chat } from "./chat";
import { People } from "./people";
import { Settings } from "./settings";
import { Tasks } from "./tasks";
import { Avatar, Confetti, Logo } from "./bits";
import { useAppState, useStore } from "./useStore";

export function Shell({ route }: { route: Route }) {
  const state = useAppState();
  const store = useStore();
  const page = route.name === "tasks" || route.name === "people" || route.name === "settings" ? route.name : "chat";
  const heard = useRef(false);
  useEffect(() => {
    if (!heard.current) {
      heard.current = true;
      return;
    }
    const latest = state.messages[state.messages.length - 1];
    if (latest && latest.senderId !== state.me?.id) playReceive();
  }, [state.messages, state.me?.id]);
  useEffect(() => {
    if (!state.notice && !state.error) return;
    const timer = window.setTimeout(() => store.clearError(), 6000);
    return () => window.clearTimeout(timer);
  }, [state.notice, state.error, store]);
  const members = state.profiles.filter((p) => !p.removedAt && p.role !== "hq");
  const here = members.filter((p) => state.onlineIds.includes(p.id));
  const pending = state.tasks.filter((t) => t.status !== "done");
  const latestByRoom = new Map(state.messages.map((m) => [m.roomId, m]));
  const tabs = [
    ["chat", "Chats"],
    ["tasks", "Tasks"],
    ["people", "People"],
    ["settings", "You"],
  ] as const;
  return (
    <div className="app">
      <header className="topbar">
        <Logo />
        <nav className="tabbar" aria-label="Sections">
          {tabs.map(([id, label]) => (
            <a key={id} href={`#/${id}`} aria-current={page === id ? "page" : undefined}>
              <Icon name={id} />
              {label}
            </a>
          ))}
        </nav>
        {state.me && (
          <a className="account" href="#/settings">
            <Avatar profile={state.me} size={36} />
            <span>{state.me.displayName}</span>
          </a>
        )}
      </header>
      {state.mode === "demo" && (
        <details className="demo">
          <summary>Demo family</summary>
          {state.demoReason}
        </details>
      )}
      {state.notice && (
        <p className="notice" role="status">
          {state.notice}
        </p>
      )}
      {state.error && (
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
        <SectionNav className="desk-nav" page={page} />
        <span className="top-room">{page === "chat" ? currentRoomName(state.rooms, state.activeRoomId, state.profiles, state.me?.id) : page}</span>
      </header>
      {state.mode === "demo" ? <p className="banner">{state.demoReason}</p> : null}
      {state.catchup ? (
        <article className="catchup">
          <strong>While you were away</strong>
          <p>{state.catchup.summary}</p>
          <button className="btn" type="button" onClick={() => void store.dismissCatchup()}>Dismiss</button>
        </article>
      ) : null}
      {state.notice ? <p className="notice">{state.notice}</p> : null}
      {state.error ? <p className="error">{state.error}</p> : null}
      <div className="body">
        <aside className="rail">
          <h2>Conversations</h2>
          {[false, true].map((dm) => (
            <div key={String(dm)}>
              <h3>{dm ? "Direct messages" : "Rooms"}</h3>
              {state.rooms
                .filter((room) => (room.kind === "dm") === dm)
                .map((room) => {
                  const label = roomLabel(room, state.profiles, state.me?.id);
                  const person =
                    dm && state.profiles.find((p) => p.id !== state.me?.id && room.dmKey?.split(":").includes(p.id));
                  const latest = latestByRoom.get(room.id);
                  const selected = room.id === state.activeRoomId && page === "chat";
                  return (
                    <button
                      key={room.id}
                      className={selected ? "chip on" : "chip"}
                      aria-current={selected ? "page" : undefined}
                      type="button"
                      onClick={() => {
                        store.setActiveRoom(room.id);
                        location.hash = `#/chat/${room.id}`;
                      }}
                    >
                      {person ? (
                        <Avatar profile={person} size={42} online={state.onlineIds.includes(person.id)} />
                      ) : (
                        <span className={"tile " + room.kind}>
                          <Icon name={dm ? "settings" : room.kind === "family" ? "home" : "hash"} />
                        </span>
                      )}
                      <span className="room-name">
                        <strong>{label}</strong>
                        <small>{dm ? "Direct message" : latest ? snippet(latest) : "No messages yet"}</small>
                      </span>
                      {state.unread[room.id] ? <span className="count">{state.unread[room.id]}</span> : null}
                    </button>
                  );
                })}
              {dm && (
                <a className="start" href="#/people">
                  <Icon name="add" size={17} />
                  New message
                </a>
              )}
              {!dm && <RoomForm inputId="desktop-room" />}
            </div>
          ))}
        </aside>
        <main key={page} className="stage page">
          {page === "chat" ? <Chat /> : null}
          {page === "tasks" ? <Tasks /> : null}
          {page === "people" ? <People /> : null}
          {page === "settings" ? <Settings /> : null}
        </main>
        {page === "chat" && (
          <aside className="sider">
            <div className="vista" aria-hidden="true" />
            <h2>
              Here now <span>{here.length}</span>
            </h2>
            <ul>
              {here.map((p) => (
                <li key={p.id}>
                  <Avatar profile={p} online size={34} />
                  {p.displayName}
                </li>
              ))}
            </ul>
            {!here.length && <p>No one else is here yet.</p>}
            <div className="overview">
              <h2>Family board</h2>
              {pending.slice(0, 3).map((t) => (
                <a key={t.id} href="#/tasks">
                  <span className={t.status} />
                  <span>
                    {t.title}
                    <small>{formatDue(t.dueOn)}</small>
                  </span>
                </a>
              ))}
              {!pending.length && <p>All caught up.</p>}
              <a className="start" href="#/tasks">
                View all tasks
              </a>
            </div>
          </aside>
        )}
      </div>
      <SectionNav className="tabbar" page={page} />
      <div className="toasts" aria-live="polite">
        {state.toasts.map((toast) => (
          <button
            key={toast.id}
            type="button"
            onClick={() => {
              if (toast.roomId) location.hash = `#/chat/${toast.roomId}`;
              store.dismissToast(toast.id);
            }}
          >
            <strong>{toast.title}</strong>
            <span>{toast.body}</span>
          </button>
        ))}
      </div>
      <Confetti burst={state.burst} />
    </div>
  );
}

function SectionNav({ className, page }: { className: string; page: string }) {
  return (
    <nav className={className} aria-label="Sections">
      <a href="#/chat" aria-current={page === "chat" ? "page" : undefined}>Chat</a>
      <a href="#/tasks" aria-current={page === "tasks" ? "page" : undefined}>Tasks</a>
      <a href="#/people" aria-current={page === "people" ? "page" : undefined}>People</a>
      <a href="#/settings" aria-current={page === "settings" ? "page" : undefined}>You</a>
    </nav>
  );
}

function currentRoomName(rooms: Room[], activeId: string | null, profiles: Profile[], meId: string | undefined) {
  const room = rooms.find((item) => item.id === activeId) ?? rooms[0];
  return room ? roomLabel(room, profiles, meId) : "Chat";
}

function RoomForm() {
  const store = useStore();
  return (
    <form className="new-room" onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const name = String(data.get("name") ?? "");
      void store.createRoom(name).then(() => { event.currentTarget.reset(); location.hash = "#/chat"; });
    }}>
      <label className="sr" htmlFor="room-name">New room</label>
      <input id="room-name" name="name" placeholder="New room" />
      <button className="btn" type="submit">Add</button>
    </form>
  );
}
