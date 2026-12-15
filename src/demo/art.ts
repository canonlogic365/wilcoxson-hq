export function picnicSvg(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">
    <defs>
      <linearGradient id="sky" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#f7c56a"/>
        <stop offset="1" stop-color="#ef7d57"/>
      </linearGradient>
    </defs>
    <rect width="640" height="400" fill="url(#sky)"/>
    <circle cx="520" cy="80" r="36" fill="#ffe7a3"/>
    <path d="M0 250 C120 210 200 280 320 240 C440 200 520 270 640 230 L640 400 L0 400 Z" fill="#2f6b4f"/>
    <path d="M0 300 C140 270 220 330 360 300 C480 276 560 320 640 300 L640 400 L0 400 Z" fill="#24563d"/>
    <rect x="180" y="210" width="280" height="18" rx="4" fill="#8a4b2f"/>
    <rect x="210" y="228" width="16" height="70" fill="#6b3a24"/>
    <rect x="414" y="228" width="16" height="70" fill="#6b3a24"/>
    <rect x="250" y="188" width="70" height="22" rx="4" fill="#f4efe6"/>
    <rect x="340" y="176" width="54" height="34" rx="6" fill="#e24b3b"/>
    <circle cx="120" cy="250" r="28" fill="#1f6f68"/>
    <circle cx="500" cy="246" r="24" fill="#2f6fed"/>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function chimeWav(): string {
  const sampleRate = 8000;
  const samples = Math.floor(sampleRate * 0.7);
  const data = new Uint8Array(samples * 2);
  for (let i = 0; i < samples; i += 1) {
    const t = i / sampleRate;
    const env = Math.min(1, t * 24) * Math.exp(-3.2 * t);
    const freq = t < 0.28 ? 523.25 : 659.25;
    const value = Math.sin(2 * Math.PI * freq * t) * env * 0.45;
    const clamped = Math.max(-1, Math.min(1, value));
    const int = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    data[i * 2] = int & 0xff;
    data[i * 2 + 1] = (int >> 8) & 0xff;
  }
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  writeText(view, 0, "RIFF");
  view.setUint32(4, 36 + data.length, true);
  writeText(view, 8, "WAVE");
  writeText(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(view, 36, "data");
  view.setUint32(40, data.length, true);
  const bytes = new Uint8Array(44 + data.length);
  bytes.set(new Uint8Array(header), 0);
  bytes.set(data, 44);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

function writeText(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
}

export const DEMO_GIFS = [
  { id: "cheers", label: "Cheers", colors: ["#e24b3b", "#e0a11b"] },
  { id: "dance", label: "Dance", colors: ["#ff4d8d", "#3ef0d2"] },
  { id: "taco", label: "Taco", colors: ["#e07a1f", "#4d7a22"] },
  { id: "hug", label: "Hug", colors: ["#c43e78", "#e0a11b"] },
  { id: "party", label: "Party", colors: ["#8b4ad6", "#3ef0d2"] },
  { id: "dog", label: "Dog", colors: ["#1f6f68", "#e0a11b"] },
] as const;
