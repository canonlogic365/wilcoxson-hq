export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function bad(message: string, status = 400): Response {
  return json({ error: message }, status);
}

export function preflight(req: Request): Response | null {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return bad("Send a POST request.", 405);
  return null;
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 20_000) throw new Error("That request is too big.");
  if (!text.trim()) return {};
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("That request was not understood.");
  }
  return parsed as Record<string, unknown>;
}

export function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function publicError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message === "Wilcoxson HQ is invite only") return "Accounts are invite only.";
  if (/already registered|already been registered|duplicate key/i.test(message)) {
    return "That username or email is already used.";
  }
  if (!message || message.length > 220 || /service_role|stack|jwt|api_key|bearer /i.test(message)) {
    return "Something went wrong. Try again in a minute.";
  }
  return message;
}
