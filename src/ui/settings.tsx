import { useState, type FormEvent } from "react";
import { PALETTE } from "../../supabase/functions/_shared/policy";
import { soundsMuted, setSoundsMuted } from "../lib/sound";
import { normalizeTheme } from "../lib/theme";
import type { ThemeName } from "../store/types";
import { useAppState, useStore } from "./useStore";

const themes: { id: ThemeName; label: string }[] = [
  { id: "dark", label: "Dark Navy" },
  { id: "light", label: "Light" },
];

export function Settings() {
  const state = useAppState();
  const store = useStore();
  const me = state.me;
  const [displayName, setDisplayName] = useState(me?.displayName ?? "");
  const [username, setUsername] = useState(me?.username ?? "");
  const [email, setEmail] = useState(me?.recoveryEmail ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [target, setTarget] = useState(me?.id ?? "");
  const [muted, setMuted] = useState(soundsMuted());
  const theme = normalizeTheme(me?.theme);
  if (!me) return null;
  const people = state.profiles.filter((profile) => !profile.removedAt && profile.role !== "hq");
  async function save(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await store.updateMe({ displayName, username, recoveryEmail: email });
      setMessage("Saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    }
  }
  const retention = store.retentionPreview();
  return (
    <section className="settings">
      <header className="chat-head">
        <h1>You</h1>
      </header>
      <h2>Theme</h2>
      <div className="tools">
        {themes.map((option) => (
          <button
            key={option.id}
            data-sample={option.id}
            aria-pressed={theme === option.id}
            className={theme === option.id ? "btn on" : "btn"}
            type="button"
            onClick={() => void store.setTheme(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <h2>Sounds</h2>
      <button
        className="btn"
        type="button"
        onClick={() => {
          const next = !muted;
          setMuted(next);
          setSoundsMuted(next);
        }}
      >
        {muted ? "Unmute sounds" : "Mute sounds"}
      </button>
      <p>
        {muted
          ? "Sounds are off on this device."
          : "A short tone plays when a message is sent or arrives. Sounds are on."}
      </p>
      <form className="stack" onSubmit={save}>
        <label>
          Name
          <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
        </label>
        <label>
          Username
          <input value={username} onChange={(event) => setUsername(event.target.value)} />
        </label>
        <label>
          Email for password resets
          <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" />
        </label>
        <div className="swatches" role="listbox" aria-label="Your color">
          {PALETTE.map((color) => (
            <button
              key={color}
              type="button"
              className="swatch"
              aria-pressed={me.color === color}
              style={{ background: color }}
              aria-label={color}
              onClick={() => void store.updateMe({ color })}
            />
          ))}
        </div>
        <label>
          Profile photo
          <input
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void store.updateMe({ avatarFile: file });
            }}
          />
        </label>
        <button className="btn primary" type="submit">
          Save profile
        </button>
      </form>
      <h2>Alerts</h2>
      <button
        className="btn"
        type="button"
        onClick={() =>
          void store
            .enablePush()
            .then(setMessage)
            .catch((err: unknown) => setError(err instanceof Error ? err.message : "Push isn't available."))
        }
      >
        Turn on push alerts
      </button>
      <p>On iPhone, add the app to the Home Screen first. iOS 16.4 or newer.</p>
      {me.role === "owner" && state.usage ? (
        <>
          <h2>HQ this month</h2>
          <p>
            ${state.usage.spentUsd.toFixed(2)} of ${state.usage.capUsd.toFixed(0)} · {state.usage.calls} calls. HQ
            pauses at $10 until next month.
          </p>
          {state.mode === "demo" ? (
            <div className="tools">
              <button className="btn" type="button" onClick={() => store.previewCap(true)}>
                Preview the $10 pause
              </button>
              <button className="btn" type="button" onClick={() => store.previewCap(false)}>
                Reset preview
              </button>
            </div>
          ) : null}
          <h2>Set someone's password</h2>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              void store
                .setMemberPassword(target, password)
                .then(() => setMessage("Password updated."))
                .catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not update."));
            }}
          >
            <select aria-label="Member" value={target} onChange={(event) => setTarget(event.target.value)}>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.displayName}
                </option>
              ))}
            </select>
            <input
              aria-label="New password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button className="btn" type="submit">
              Set password
            </button>
          </form>
        </>
      ) : null}
      {!me.isKid && state.kidPrompts.length ? (
        <>
          <h2>Kid questions to HQ</h2>
          <ul>
            {state.kidPrompts.map((prompt) => (
              <li key={prompt.id}>{state.profiles.find((profile) => profile.id === prompt.userId)?.displayName ?? "Kid account"}: {prompt.body}</li>
            ))}
          </ul>
        </>
      ) : null}
      <h2>Keeping the porch tidy</h2>
      <p>Messages, photos, voice notes, and tasks older than 90 days are deleted automatically, including the files.</p>
      <p>
        Waiting to be cleared from what's loaded: {retention.messages} messages, {retention.tasks} tasks,{" "}
        {retention.media} files.
      </p>
      {message ? <p className="notice">{message}</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <div className="tools">
        <a className="btn" href="#/door">
          Front door
        </a>
        {state.mode === "demo" ? (
          <a className="btn" href={import.meta.env.BASE_URL}>
            Try the live porch
          </a>
        ) : (
          <a className="btn" href={`${import.meta.env.BASE_URL}?demo=1`}>
            Sample family
          </a>
        )}
        <button
          className="btn"
          type="button"
          onClick={() =>
            void store.signOut().then(() => {
              location.hash = "#/door";
            })
          }
        >
          Sign out
        </button>
      </div>
    </section>
  );
}
