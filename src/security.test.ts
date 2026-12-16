import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { isDemoConfig, wantsDemo } from "./config";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sql = readFileSync(join(root, "supabase/migrations/20261215120000_init.sql"), "utf8");
const hqSql = readFileSync(join(root, "supabase/migrations/20261216120000_hq_assistant.sql"), "utf8");
const configJs = readFileSync(join(root, "public/config.js"), "utf8");

describe("database rules", () => {
  it("turns on row level security for every table", () => {
    const tables = [...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((match) => match[1]);
    expect(tables.length).toBeGreaterThanOrEqual(12);
    for (const table of tables) {
      expect(sql).toContain(`alter table public.${table} enable row level security`);
    }
  });

  it("protects the owner, invites, the cap, and 90-day cleanup", () => {
    expect(sql).toContain("check (username is null or username ~ '^[a-z0-9_]{3,20}$' or (role = 'hq' and username = 'hq')),");
    expect(sql).toContain("The owner cannot be removed");
    expect(sql).toContain("Wilcoxson HQ is invite only");
    expect(sql).toContain("interval '7 days'");
    expect(sql).toContain("interval '90 days'");
    expect(sql).toContain("recent >= 5");
    expect(sql).toContain("recent >= 30");
    expect(sql).toContain("'cap_usd', 10");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("public = false");
    for (const table of ["plan_cards", "plan_items", "reminders", "hq_catchups", "hq_prompts"]) {
      expect(hqSql).toContain(`alter table public.${table} enable row level security`);
      expect(hqSql).toContain(`delete from public.${table}`);
    }
    expect(hqSql).toContain("wilcoxson-reminders");
    expect(hqSql).toContain("is_kid");
    expect(sql).toContain("bucket_id = 'media'");
  });
});

describe("public config", () => {
  it("has the project URL and publishable key, and demo still has a door", () => {
    expect(configJs).toContain("https://kfkkgbhidufnsymtirlu.supabase.co");
    expect(configJs).toContain("sb_publishable_hiGODgPdKhm3j6uZA1-R-Q_y8h9LSUL");
    expect(configJs).not.toMatch(/sb_secret_[A-Za-z0-9_-]{8,}/);
    expect(isDemoConfig({
      supabaseUrl: "https://kfkkgbhidufnsymtirlu.supabase.co",
      supabaseAnonKey: "sb_publishable_hiGODgPdKhm3j6uZA1-R-Q_y8h9LSUL",
    })).toBe(false);
    expect(isDemoConfig({ supabaseUrl: "https://kfkkgbhidufnsymtirlu.supabase.co", supabaseAnonKey: "" })).toBe(true);
    expect(wantsDemo("?demo=1")).toBe(true);
    expect(wantsDemo("")).toBe(false);
    const client = createClient("https://kfkkgbhidufnsymtirlu.supabase.co", "sb_publishable_hiGODgPdKhm3j6uZA1-R-Q_y8h9LSUL");
    expect(client).toBeTruthy();
  });

  it("uses a supabase-js that understands sb_publishable keys", () => {
    const pkg = JSON.parse(readFileSync(join(root, "node_modules/@supabase/supabase-js/package.json"), "utf8")) as { version: string };
    const [major, minor] = pkg.version.split(".").map(Number);
    expect(major).toBe(2);
    expect(minor).toBeGreaterThanOrEqual(110);
  });
});

describe("no secrets in the repo", () => {
  it("does not contain private keys or service credentials", () => {
    const files = walk(root).filter((file) => !file.includes(`${join("node_modules")}`) && !file.includes(`${join("dist")}`));
    const text = files.map((file) => readFileSync(file, "utf8")).join("\n");
    expect(text).not.toMatch(/sb_secret_[A-Za-z0-9_-]{8,}/);
    expect(text).not.toMatch(/-----BEGIN [A-Z ]*PRIVATE KEY-----/);
    expect(text).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/);
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name: string) => {
    if (name === "node_modules" || name === "dist" || name === ".git") return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path;
  });
}
