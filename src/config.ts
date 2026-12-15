export type AppConfig = {
  supabaseUrl: string;
  supabaseAnonKey: string;
};

export function readConfig(): AppConfig {
  const raw = window.WILCOXSON_CONFIG;
  return {
    supabaseUrl: (raw?.supabaseUrl ?? "").trim(),
    supabaseAnonKey: (raw?.supabaseAnonKey ?? "").trim(),
  };
}

const PLACEHOLDER = /YOUR_|PASTE_|changeme|placeholder/i;

/** True when the public config is still blank, so the app cannot try the live porch. */
export function isDemoConfig(config: AppConfig): boolean {
  if (!config.supabaseUrl || !config.supabaseAnonKey) return true;
  if (PLACEHOLDER.test(config.supabaseUrl) || PLACEHOLDER.test(config.supabaseAnonKey)) return true;
  return false;
}

/** `?demo=1` always opens the sample family, even when the live project is configured. */
export function wantsDemo(search: string): boolean {
  const query = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(query).get("demo") === "1";
}

export async function probeBackend(config: AppConfig): Promise<{ ok: true } | { ok: false; reason: string }> {
  const url = config.supabaseUrl.replace(/\/$/, "");
  try {
    const response = await fetch(`${url}/functions/v1/status`, {
      method: "POST",
      headers: {
        apikey: config.supabaseAnonKey,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404 || response.status >= 500) {
      return {
        ok: false,
        reason: "The live porch isn't ready yet, so you're visiting the sample family. Finish SETUP.md, then open this site without ?demo=1.",
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      reason: "The live porch didn't answer, so you're visiting the sample family. Check your connection, or add ?demo=1 to stay here on purpose.",
    };
  }
}
