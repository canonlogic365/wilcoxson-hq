const shapes = {
  chat: "M21 11a9 9 0 0 1-9 9 10 10 0 0 1-4-.9L3 21l1.4-5A9 9 0 1 1 21 11ZM8 10h8m-8 4h5",
  tasks: "M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-4M9 3h6v5H9zM8 14l3 3 5-6",
  people: "M15 21v-2a6 5 0 0 0-12 0v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm4-3a4 4 0 0 1 0 7m0 3q5 1 5 7",
  settings: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-1a8 6 0 0 1 16 0v1Z",
  home: "M3 10l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z",
  hash: "M10 3 6 21M18 3l-4 18M4 9h17M3 15h17",
  add: "M5 12h14M12 5v14",
  photo:
    "M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2ZM3 17l5-5 4 4 4-6 5 6M11 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0Z",
  shout: "M3 9h5l12-5v16L8 15H3ZM8 9v6M5 15l2 6h3l-2-6",
  sparkle: "M10 4c1.2 6.3 2.1 7.3 8 9-5.9 1.4-6.8 2.5-8 9-1.3-6.5-2.1-7.6-8-9 5.9-1.7 6.7-2.7 8-9Zm9-3v6m-3-3h6",
  sticker:
    "M21 13a8 8 0 0 1-8 8H9a6 6 0 0 1-6-6V9a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6ZM13 21v-4a4 4 0 0 1 4-4h4M8 9h.1M13 9h.1M8 13q1 1 2 1",
  voice: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4",
  send: "m3 3 19 9-19 9 3-9zM6 12h15",
  reply: "M9 5 2 11l7 6v-4c5 0 9 1 13 6-1-8-5-10-13-10Z",
  smile: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM8 10h.2m7.6 0h.2m-8 5q4 4 8 0",
  trash: "M4 6h16m-11 0V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  stop: "M5 5h14v14H5Z",
  lock: "M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
};
export function Icon({ name, size = 20 }: { name: keyof typeof shapes; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={shapes[name]} />
    </svg>
  );
}
