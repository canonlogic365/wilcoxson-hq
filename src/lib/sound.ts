const STORAGE_KEY = "wilcoxson-hq-sound";

let muted = readMuted();
let audio: AudioContext | null = null;

function readMuted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "off";
  } catch {
    return false;
  }
}

export function soundsMuted(): boolean {
  return muted;
}

export function setSoundsMuted(value: boolean): void {
  muted = value;
  try {
    localStorage.setItem(STORAGE_KEY, value ? "off" : "on");
  } catch {
    /* private mode */
  }
}

function context(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audio) audio = new Ctx();
  return audio;
}

export function unlockSound(): void {
  const ctx = context();
  if (ctx && ctx.state === "suspended") void ctx.resume();
}

function chime(notes: { freq: number; at: number; dur: number; gain: number; type?: OscillatorType }[]): void {
  if (muted) return;
  const ctx = context();
  if (!ctx) return;
  const start = () => {
    const now = ctx.currentTime;
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type ?? "sine";
      osc.frequency.setValueAtTime(note.freq, now + note.at);
      gain.gain.setValueAtTime(0.0001, now + note.at);
      gain.gain.exponentialRampToValueAtTime(note.gain, now + note.at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.at + note.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.at);
      osc.stop(now + note.at + note.dur + 0.02);
    }
  };
  if (ctx.state === "suspended") void ctx.resume().then(start);
  else start();
}

export function playSend(): void {
  chime([
    { freq: 523, at: 0, dur: 0.08, gain: 0.045 },
    { freq: 784, at: 0.06, dur: 0.11, gain: 0.035 },
  ]);
}

export function playReceive(): void {
  chime([
    { freq: 392, at: 0, dur: 0.09, gain: 0.04, type: "triangle" },
    { freq: 587, at: 0.07, dur: 0.13, gain: 0.03 },
  ]);
}

if (typeof window !== "undefined") {
  const unlock = () => {
    unlockSound();
    window.removeEventListener("pointerdown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
}
