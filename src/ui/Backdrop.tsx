import { useEffect, useRef } from "react";
import { markMotion, shouldSimplifyMotion } from "../lib/motion";

export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let simplify = shouldSimplifyMotion();
    markMotion(simplify);
    let frame = 0;
    let running = true;
    const started = performance.now();
    let frames = 0;
    let watched = false;

    const resize = () => {
      const ratio = Math.min(simplify ? 1 : 1.25, window.devicePixelRatio || 1);
      canvas.width = Math.floor(window.innerWidth * ratio);
      canvas.height = Math.floor(window.innerHeight * ratio);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();

    const colors = () => {
      const style = getComputedStyle(document.documentElement);
      return {
        deep: style.getPropertyValue("--bg").trim() || "#071428",
        wave: style.getPropertyValue("--wave").trim() || "rgba(59,130,246,0.35)",
        mist: style.getPropertyValue("--mist").trim() || "rgba(147,197,253,0.25)",
        particle: style.getPropertyValue("--particle").trim() || "rgba(255,255,255,0.8)",
      };
    };

    const paint = (time: number) => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const palette = colors();
      ctx.clearRect(0, 0, width, height);
      const gradient = ctx.createLinearGradient(0, 0, width, height);
      gradient.addColorStop(0, palette.deep);
      gradient.addColorStop(1, palette.mist);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
      const drift = simplify ? 0 : time / 4000;
      for (let layer = 0; layer < 3; layer += 1) {
        ctx.beginPath();
        const amp = 14 + layer * 8;
        const base = height * (0.55 + layer * 0.12);
        ctx.moveTo(0, height);
        for (let x = 0; x <= width; x += 12) {
          const y = base + Math.sin(x / (140 + layer * 40) + drift + layer) * amp;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fillStyle = layer === 0 ? palette.wave : palette.mist;
        ctx.globalAlpha = simplify ? 0.35 : 0.45 - layer * 0.08;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (!simplify) {
        for (let i = 0; i < 16; i += 1) {
          const px = ((i * 97 + time / 40) % (width + 40)) - 20;
          const py = (height * ((i * 0.17) % 1) + Math.sin(time / 900 + i) * 18) % height;
          ctx.beginPath();
          ctx.fillStyle = palette.particle;
          ctx.globalAlpha = 0.35;
          ctx.arc(px, py, 1.4 + (i % 3), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    };

    const loop = (time: number) => {
      if (!running || document.hidden) return;
      paint(time);
      frames += 1;
      if (!watched && !simplify && time - started > 900) {
        watched = true;
        const fps = (frames * 1000) / (time - started);
        if (fps < 24) {
          simplify = true;
          markMotion(true);
          resize();
          paint(time);
          return;
        }
      }
      frame = requestAnimationFrame(loop);
    };

    const kick = () => {
      if (!running || document.hidden) return;
      cancelAnimationFrame(frame);
      if (simplify) paint(performance.now());
      else frame = requestAnimationFrame(loop);
    };

    const onVisibility = () => {
      if (document.hidden) cancelAnimationFrame(frame);
      else kick();
    };

    const onResize = () => {
      resize();
      if (simplify || document.hidden) paint(performance.now());
    };
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    const observer = new MutationObserver(() => {
      if (simplify || document.hidden) paint(performance.now());
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    kick();

    return () => {
      running = false;
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", onResize);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={ref} className="backdrop" aria-hidden="true" />;
}
