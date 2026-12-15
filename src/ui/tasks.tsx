import { useState, type FormEvent, type PointerEvent } from "react";
import { formatDue } from "../lib/format";
import type { Task, TaskStatus } from "../store/types";
import { useAppState, useStore } from "./useStore";

const columns: { id: TaskStatus; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "doing", label: "Doing" },
  { id: "done", label: "Done" },
];

export function Tasks() {
  const state = useAppState();
  const store = useStore();
  const [title, setTitle] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [error, setError] = useState<string | null>(null);
  const people = state.profiles.filter((profile) => !profile.removedAt && profile.role !== "hq");

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    try {
      await store.addTask({ title, assigneeId: assigneeId || null, dueOn: dueOn || null });
      setTitle("");
      setDueOn("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Try again.");
    }
  }

  return (
    <section className="tasks">
      <header className="chat-head">
        <h1>Family board</h1>
      </header>
      <form className="task-form" onSubmit={onSubmit}>
        <label className="sr" htmlFor="task-title">
          New task
        </label>
        <input
          id="task-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Add a chore"
          required
        />
        <select aria-label="Assignee" value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}>
          <option value="">Anyone</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.displayName}
            </option>
          ))}
        </select>
        <input aria-label="Due date" type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
        <button className="btn primary" type="submit">
          Add
        </button>
      </form>
      {error ? <p className="error">{error}</p> : null}
      <div className="board">
        {columns.map((column) => (
          <div key={column.id} className="column" data-column={column.id}>
            <h2>
              {column.label} <small>{state.tasks.filter((t) => t.status === column.id).length}</small>
            </h2>
            {state.tasks
              .filter((task) => task.status === column.id)
              .sort((a, b) => a.position - b.position)
              .map((task, index) => (
                <TaskCard key={task.id} task={task} index={index} people={people} />
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}

function TaskCard({
  task,
  index,
  people,
}: {
  task: Task;
  index: number;
  people: { id: string; displayName: string }[];
}) {
  const store = useStore();
  function onPointerDown(_event: PointerEvent<HTMLButtonElement>) {
    const up = (ev: globalThis.PointerEvent) => {
      window.removeEventListener("pointerup", up);
      const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-column]");
      const status = target?.getAttribute("data-column");
      if (status === "todo" || status === "doing" || status === "done") {
        const cards = target?.querySelectorAll("article").length ?? index;
        void store.moveTask(task.id, status, cards);
      }
    };
    window.addEventListener("pointerup", up);
  }
  const assignee = people.find((person) => person.id === task.assigneeId);
  return (
    <article className="card task-card">
      <button className="handle" type="button" data-drag aria-label="Drag task" onPointerDown={onPointerDown}>
        ⋮⋮
      </button>
      <h3>{task.title}</h3>
      <p>
        {assignee ? assignee.displayName : "Anyone"} · {formatDue(task.dueOn)}
      </p>
      <label className="sr" htmlFor={`move-${task.id}`}>
        Move
      </label>
      <select
        id={`move-${task.id}`}
        value={task.status}
        onChange={(event) => void store.moveTask(task.id, event.target.value as TaskStatus, 0)}
      >
        <option value="todo">To do</option>
        <option value="doing">Doing</option>
        <option value="done">Done</option>
      </select>
      <button className="btn" type="button" onClick={() => void store.deleteTask(task.id)}>
        Remove
      </button>
    </article>
  );
}
