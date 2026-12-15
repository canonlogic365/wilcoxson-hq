import { useState, type FormEvent } from "react";
import { Icon } from "./icon";
import { InstallGuide, Logo } from "./bits";
import { useAppState, useStore } from "./useStore";
import type { Route } from "../App";

export function Door({ route }: { route: Route }) {
  const state = useAppState();
  const screen = route.name === "signin" || route.name === "start" || route.name === "reset" ? route.name : "welcome";
  return (
    <main className="door entrance">
      <section className="scene">
        <Logo large />
        <h1>Welcome home.</h1>
        <p>The family porch, wherever you are.</p>
      </section>
      <section className="entry">
        {screen === "welcome" && (
          <>
            <span className="eyeline">
              <Icon name="lock" size={15} />
              Private family space
            </span>
            <h2>Come on in</h2>
            <p>Catch up in chat, share photos and see what’s on the family board.</p>
          </>
        )}
        {state.mode === "demo" ? <p className="banner">{state.demoReason}</p> : null}
        {state.me ? (
          <a className="btn" href="#/chat">
            Back to the porch
          </a>
        ) : null}
        {screen === "welcome" ? <Welcome /> : null}
        {screen === "signin" ? <SignIn /> : null}
        {screen === "start" ? <CreateOwner /> : null}
        {screen === "reset" ? <ResetRequest /> : null}
        <details className="install">
          <summary>Add to home screen</summary>
          <InstallGuide />
        </details>
      </section>
    </main>
  );
}

function Welcome() {
  const state = useAppState();
  const store = useStore();
  const demo = state.mode === "demo";
  return (
    <div className="stack">
      {demo ? (
        <button
          className="btn primary"
          type="button"
          onClick={() => {
            store.enterDemo();
            location.hash = "#/chat";
          }}
        >
          Step inside the demo
        </button>
      ) : null}
      {!demo && state.needsOwner ? (
        <a className="btn primary" href="#/start">
          Create the owner account
        </a>
      ) : null}
      {!demo && !state.needsOwner ? (
        <a className="btn primary" href="#/signin">
          Sign in
        </a>
      ) : null}
      {demo ? (
        <a className="btn" href="#/signin">
          Preview sign in
        </a>
      ) : (
        <a className="btn" href={state.needsOwner ? "#/signin" : "#/start"}>
          {state.needsOwner ? "I already have an account" : "First time? Create the owner"}
        </a>
      )}
      <a className="text-link" href="#/reset">
        Forgot password
      </a>
      {demo ? (
        <a className="text-link" href={import.meta.env.BASE_URL}>
          Try the live porch
        </a>
      ) : (
        <a className="text-link" href={`${import.meta.env.BASE_URL}?demo=1`}>
          Look around the sample family
        </a>
      )}
    </div>
  );
}

function SignIn() {
  const store = useStore();
  const state = useAppState();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await store.signIn(username, password);
      location.hash = "#/chat";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <form className="stack card" onSubmit={onSubmit}>
      <h2>Sign in</h2>
      {state.mode === "demo" ? (
        <p>
          Demo sign-in is <strong>morgan</strong> / <strong>porchlight</strong>.
        </p>
      ) : null}
      <label>
        Username
        <input
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoComplete="username"
          required
        />
      </label>
      <label>
        Password
        <input
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" type="submit" disabled={pending}>
        {pending ? "Checking…" : "Sign in"}
      </button>
      <a className="text-link" href="#/door">
        Back
      </a>
    </form>
  );
}

function CreateOwner() {
  return <AccountForm title="Create the owner account" submitLabel="Create owner" mode="owner" />;
}

export function Join({ token }: { token: string }) {
  const state = useAppState();
  if (state.mode === "live" && state.me) {
    return (
      <main className="door">
        <Logo large />
        <p>
          You're already signed in. Invite links are for a new person. Send them the link instead of opening it
          yourself.
        </p>
        <a className="btn primary" href="#/chat">
          Back to the porch
        </a>
      </main>
    );
  }
  return (
    <main className="door">
      <Logo large />
      <p>You're invited onto the Wilcoxson porch. Adults in the family only. Pick a username and a password.</p>
      <AccountForm title="Join the family" submitLabel="Join" mode="join" token={token} />
    </main>
  );
}

export function NewPassword() {
  const store = useStore();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    try {
      await store.completeReset(password);
      location.hash = "#/chat";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Try again.");
    }
  }
  return (
    <main className="door">
      <Logo large />
      <form className="stack card" onSubmit={onSubmit}>
        <h2>Choose a new password</h2>
        <label>
          New password
          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            autoComplete="new-password"
            required
          />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <button className="btn primary" type="submit">
          Save password
        </button>
      </form>
    </main>
  );
}

function ResetRequest() {
  const store = useStore();
  const [username, setUsername] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      setMessage(await store.requestReset(username));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Try again.");
    }
  }
  return (
    <form className="stack card" onSubmit={onSubmit}>
      <h2>Reset a password</h2>
      <p>
        This works when that person saved an email on their profile. Otherwise the owner can set a new password in
        Settings.
      </p>
      <label>
        Username
        <input value={username} onChange={(event) => setUsername(event.target.value)} required />
      </label>
      {message ? <p className="notice">{message}</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" type="submit">
        Send reset link
      </button>
      <a className="text-link" href="#/signin">
        Back to sign in
      </a>
    </form>
  );
}

function AccountForm({
  title,
  submitLabel,
  mode,
  token = "",
}: {
  title: string;
  submitLabel: string;
  mode: "owner" | "join";
  token?: string;
}) {
  const store = useStore();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const input = { username, password, displayName, recoveryEmail };
    try {
      if (mode === "owner") await store.bootstrapOwner(input);
      else await store.redeemInvite(token, input);
      location.hash = "#/chat";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <form className="stack card" onSubmit={onSubmit}>
      <h2>{title}</h2>
      <label>
        Username
        <input
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoComplete="username"
          required
        />
      </label>
      <label>
        Name on the porch
        <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Aunt June" />
      </label>
      <label>
        Password
        <input
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          type="password"
          autoComplete="new-password"
          required
        />
      </label>
      <label>
        Email for password resets, optional
        <input
          value={recoveryEmail}
          onChange={(event) => setRecoveryEmail(event.target.value)}
          type="email"
          autoComplete="email"
        />
      </label>
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" type="submit" disabled={pending}>
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
