import { useState } from "react";
import { Icon } from "./icon";
import { useStore } from "./useStore";

export function RoomForm({ inputId }: { inputId: string }) {
  const store = useStore();
  const [error, setError] = useState("");
  return (
    <details className="create">
      <summary className="start">
        <Icon name="add" size={17} />
        New room
      </summary>
      <form
        className="new-room"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const name = String(data.get("name") ?? "");
          setError("");
          void store
            .createRoom(name)
            .then(() => {
              form.reset();
              form.closest("details")?.removeAttribute("open");
              location.hash = "#/chat";
            })
            .catch(() => setError("Could not open the room. Check the name and try again."));
        }}
      >
        <label className="sr" htmlFor={inputId}>
          New room
        </label>
        <input id={inputId} name="name" placeholder="New room" />
        <button className="btn" type="submit">
          Add
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </details>
  );
}
