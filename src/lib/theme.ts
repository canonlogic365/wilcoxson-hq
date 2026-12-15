import type { ThemeName } from "../store/types";

/** Old saved values map to the nearest current theme. Unknown values become Dark Navy. */
export function normalizeTheme(value: string | null | undefined): ThemeName {
  if (value === "light" || value === "soft") return "light";
  return "dark";
}

export function themeColor(theme: ThemeName): string {
  return theme === "light" ? "#f4f7fb" : "#071428";
}
