import { describe, expect, it } from "vitest";
import { normalizeTheme } from "./lib/theme";

describe("theme migration", () => {
  it("keeps light and dark and maps the old themes", () => {
    expect(normalizeTheme("light")).toBe("light");
    expect(normalizeTheme("dark")).toBe("dark");
    expect(normalizeTheme("soft")).toBe("light");
    expect(normalizeTheme("aurora")).toBe("dark");
    expect(normalizeTheme(undefined)).toBe("dark");
    expect(normalizeTheme("nope")).toBe("dark");
  });
});
