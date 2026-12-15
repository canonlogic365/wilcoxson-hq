type MemoryNavigator = Navigator & { deviceMemory?: number };

export function shouldSimplifyMotion(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
  const ua = navigator.userAgent;
  if (/Silk/i.test(ua)) return true;
  const cores = navigator.hardwareConcurrency || 8;
  const memory = (navigator as MemoryNavigator).deviceMemory;
  return cores <= 4 && typeof memory === "number" && memory <= 2;
}

export function markMotion(simplified: boolean): void {
  document.documentElement.dataset.motion = simplified ? "reduce" : "full";
}
