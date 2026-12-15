import { useEffect, useRef, type ReactNode } from "react";
import { deviceKind } from "../lib/format";
import type { Profile } from "../store/types";

export function Logo({ large = false }: { large?: boolean }) {
  return (
    <span className={large ? "brand brand-large" : "brand"}>
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 48 48">
          <rect x="4" y="4" width="40" height="40" rx="12" fill="#0b1f44" />
          <path d="M10 30 C16 22 22 34 28 24 C32 18 36 22 40 18" fill="none" stroke="#60a5fa" strokeWidth="3" strokeLinecap="round" />
          <path d="M14 18 L24 10 L34 18 V34 H14 Z" fill="#3b82f6" />
          <rect x="21" y="24" width="6" height="10" fill="#eff6ff" />
        </svg>
      </span>
      <span>
        <strong>Wilcoxson</strong>
        <em>HQ</em>
      </span>
    </span>
  );
}

export function Avatar({ profile, online = false, size = 40 }: { profile: Profile; online?: boolean; size?: number }) {
  const style = { width: size, height: size, background: profile.color };
  return (
    <span className="avatar" style={style} title={profile.displayName}>
      {profile.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : initials(profile.displayName)}
      {online ? <i className="dot" /> : null}
    </span>
  );
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
}

export function Sticker({ id }: { id: string }) {
  const art = stickerArt[id] ?? stickerArt.porch;
  return (
    <svg className="sticker" viewBox="0 0 80 80" role="img" aria-label={art.label}>
      <rect width="80" height="80" rx="22" fill={art.bg} />
      {art.body}
    </svg>
  );
}

const stickerArt: Record<string, { label: string; bg: string; body: ReactNode }> = {
  porch: { label: "Porch", bg: "#2a1740", body: <path d="M16 40 L40 18 L64 40 V64 H16 Z" fill="#fff6e8" /> },
  taco: {
    label: "Taco",
    bg: "#fff6e8",
    body: (
      <>
        <path d="M12 36 C28 62 52 62 68 36 C52 46 28 46 12 36 Z" fill="#e0a11b" />
        <path d="M18 36 C30 48 50 48 62 36" fill="#4d7a22" />
        <circle cx="30" cy="34" r="3" fill="#e24b3b" />
        <circle cx="42" cy="32" r="3" fill="#e07a1f" />
        <circle cx="52" cy="35" r="3" fill="#c43e78" />
      </>
    ),
  },
  heart: { label: "Heart", bg: "#ffd7df", body: <path d="M40 62 C18 46 16 28 28 22 C34 18 40 24 40 24 C40 24 46 18 52 22 C64 28 62 46 40 62 Z" fill="#e24b3b" /> },
  coffee: { label: "Coffee", bg: "#efe0cf", body: <rect x="24" y="24" width="28" height="32" rx="6" fill="#6b3a24" /> },
  cake: { label: "Cake", bg: "#ffe7f1", body: <rect x="18" y="34" width="44" height="26" rx="6" fill="#e24b3b" /> },
  dog: { label: "Dog", bg: "#efe6c8", body: <circle cx="40" cy="42" r="16" fill="#8a5a2b" /> },
  sun: { label: "Sun", bg: "#fff1c2", body: <circle cx="40" cy="40" r="14" fill="#e0a11b" /> },
  stars: { label: "Stars", bg: "#e7e4ff", body: <path d="M40 16 L44 32 L60 34 L48 44 L52 60 L40 50 L28 60 L32 44 L20 34 L36 32 Z" fill="#8b4ad6" /> },
  highfive: { label: "High five", bg: "#d9f3ee", body: <path d="M28 50 V24 H36 V50 H44 V28 H52 V50 H22 V36 H28 Z" fill="#1f6f68" /> },
  balloon: { label: "Balloon", bg: "#ffe1f4", body: <ellipse cx="40" cy="34" rx="16" ry="20" fill="#c43e78" /> },
};

export function DemoGif({ id }: { id: string }) {
  const name = id.replace(/^demo:/, "");
  return <span className={`demo-gif gif-${name}`}>{name}</span>;
}

export function Confetti({ burst }: { burst: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!burst) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (document.documentElement.dataset.motion === "reduce") return;
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const colors = ["#e24b3b", "#e0a11b", "#1f6f68", "#ff4d8d", "#3ef0d2", "#ffe56a"];
    const parts = Array.from({ length: 80 }, () => ({
      x: width * 0.5,
      y: height * 0.62,
      vx: (Math.random() - 0.5) * 14,
      vy: -8 - Math.random() * 8,
      g: 0.22 + Math.random() * 0.12,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 6,
      color: colors[Math.floor(Math.random() * colors.length)],
      rot: Math.random() * 6,
      spin: (Math.random() - 0.5) * 0.3,
      life: 1,
    }));
    let frame = 0;
    let raf = 0;
    const tick = () => {
      ctx.clearRect(0, 0, width, height);
      let alive = false;
      for (const part of parts) {
        part.life -= 0.012;
        if (part.life <= 0) continue;
        alive = true;
        part.vy += part.g;
        part.x += part.vx;
        part.y += part.vy;
        part.rot += part.spin;
        ctx.save();
        ctx.translate(part.x, part.y);
        ctx.rotate(part.rot);
        ctx.globalAlpha = Math.max(0, part.life);
        ctx.fillStyle = part.color;
        ctx.fillRect(-part.w / 2, -part.h / 2, part.w, part.h);
        ctx.restore();
      }
      frame += 1;
      if (alive && frame < 180) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [burst]);
  return <canvas ref={ref} className="confetti" aria-hidden="true" />;
}

export function InstallGuide() {
  const kind = deviceKind();
  return (
    <section className="guide" aria-label="Add to Home Screen">
      <h2>Add the porch to your home screen</h2>
      <p>Push alerts on an iPhone only work from the home screen icon, on iOS 16.4 or newer.</p>
      <article className={kind === "ios" ? "guide-card on" : "guide-card"}>
        <h3>iPhone</h3>
        <ol>
          <li>Open this page in Safari.</li>
          <li>Tap Share, the square with the arrow.</li>
          <li>Tap Add to Home Screen, then Add.</li>
          <li>Open Wilcoxson HQ from the new icon.</li>
        </ol>
      </article>
      <article className={kind === "android" ? "guide-card on" : "guide-card"}>
        <h3>Android</h3>
        <ol>
          <li>Open this page in Chrome.</li>
          <li>Tap the three-dot menu.</li>
          <li>Tap Install app, or Add to Home screen.</li>
          <li>Open it from the icon.</li>
        </ol>
      </article>
      <article className={kind === "silk" ? "guide-card on" : "guide-card"}>
        <h3>Fire tablet, Silk</h3>
        <ol>
          <li>Open this page in the Silk browser.</li>
          <li>Tap the menu.</li>
          <li>Tap Add to Home.</li>
          <li>Some Fire tablets don't do web push. You'll still see alerts while the app is open.</li>
        </ol>
      </article>
    </section>
  );
}

