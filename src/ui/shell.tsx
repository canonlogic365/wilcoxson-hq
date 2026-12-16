import { useEffect, useRef } from "react";
import type { Route } from "../App";
import { roomLabel } from "../lib/format";
import type { Profile, Room } from "../store/types";
import { Chat } from "./chat";
import { People } from "./people";
import { Settings } from "./settings";
import { Tasks } from "./tasks";
import { playReceive } from "../lib/sound";
import { Confetti, Logo } from "./bits";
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
  return (
    <div className="app">
      <header className="topbar">
        <Logo />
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
          <h2>Rooms</h2>
          {state.rooms.map((room) => (
            <button key={room.id} className={room.id === state.activeRoomId && page === "chat" ? "chip on" : "chip"} type="button" onClick={() => { store.setActiveRoom(room.id); location.hash = `#/chat/${room.id}`; }}>
              {roomLabel(room, state.profiles, state.me?.id)}
              {state.unread[room.id] ? <span className="count">{state.unread[room.id]}</span> : null}
            </button>
          ))}
          <RoomForm />
        </aside>
        <main key={page} className="stage page">
          {page === "chat" ? <Chat /> : null}
          {page === "tasks" ? <Tasks /> : null}
          {page === "people" ? <People /> : null}
          {page === "settings" ? <Settings /> : null}
        </main>
        <aside className="sider">
          <h2>Here now</h2>
          <ul>
            {state.profiles.filter((profile) => state.onlineIds.includes(profile.id) && !profile.removedAt).map((profile) => (
              <li key={profile.id}><i className="dot inline" /> {profile.displayName}</li>
            ))}
          </ul>
        </aside>
      </div>
      <SectionNav className="tabbar" page={page} />
      <div className="toasts" aria-live="polite">
        {state.toasts.map((toast) => (
          <button key={toast.id} type="button" onClick={() => { if (toast.roomId) location.hash = `#/chat/${toast.roomId}`; store.dismissToast(toast.id); }}>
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
