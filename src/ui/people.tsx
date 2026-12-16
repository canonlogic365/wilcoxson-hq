import { useState } from "react";
import { inviteLink } from "../lib/format";
import { Avatar } from "./bits";
import { useAppState, useStore } from "./useStore";

export function People() {
  const state = useAppState();
  const store = useStore();
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const people = state.profiles.filter((profile) => !profile.removedAt);
  async function invite() {
    setError(null);
    try {
      const created = await store.createInvite();
      if (created.token) setLink(inviteLink(created.token));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not make an invite.");
    }
  }
  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setError(null);
    } catch {
      setError("Select the link and copy it.");
    }
  }
  return (
    <section className="people">
      <header className="chat-head">
        <h1>Family</h1>
        <button className="btn primary" type="button" onClick={() => void invite()}>
          Invite
        </button>
        <div>
          <h1>People</h1>
          <p>Everyone in the family</p>
        </div>
        <button className="btn primary" type="button" onClick={() => void invite()}>Invite</button>
      </header>
      <p>Any adult can invite or remove someone. The owner stays.</p>
      {link ? (
        <div className="card">
          <p>One person, good for 7 days. Copy it now. We only show the link once.</p>
          <p className="link-box">{link}</p>
          <button className="btn" type="button" onClick={() => void copy()}>
            Copy link
          </button>
        </div>
      ) : null}
      {state.mode === "demo" ? (
        <p>
          <a href="#/join/expired-demo">Try an expired invite</a>
        </p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      <ul className="person-list">
        {people.map((person) => (
          <li key={person.id}>
            <Avatar profile={person} online={state.onlineIds.includes(person.id)} />
            <div>
              <strong>{person.displayName}</strong>
              <p>{person.role === "owner" ? "Owner" : person.role === "hq" ? "Helper" : `@${person.username}`}</p>
              <strong style={{ color: person.color }}>{person.displayName}</strong>
              <p>{person.role === "owner" ? "Owner" : person.role === "hq" ? "Helper" : person.isKid ? "Kid account" : `@${person.username}`}</p>
            </div>
            {person.role === "member" ? (
              <>
                <button
                  className="btn"
                  type="button"
                  onClick={() =>
                    void store.openDm(person.id).then((id) => {
                      location.hash = `#/chat/${id}`;
                    })
                  }
                >
                  Message
                </button>
                {pending === person.id ? (
                  <button
                    className="btn danger"
                    type="button"
                    onClick={() =>
                      void store
                        .removeMember(person.id)
                        .then(() => setPending(null))
                        .catch((err: unknown) =>
                          setError(err instanceof Error ? err.message : "Could not remove them."),
                        )
                    }
                  >
                    Confirm remove
                  </button>
                ) : (
                  <button className="btn" type="button" onClick={() => setPending(person.id)}>
                    Remove
                  </button>
                )}
                {state.me && !state.me.isKid && person.id !== state.me.id ? (
                  <button className="btn" type="button" onClick={() => void store.setKidFlag(person.id, !person.isKid).catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not update that account."))}>{person.isKid ? "Mark adult" : "Mark as kid"}</button>
                ) : null}
              </>
            ) : person.role === "hq" ? (
              <button
                className="btn"
                type="button"
                onClick={() => {
                  location.hash = "#/chat";
                }}
              >
                Ask HQ
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
