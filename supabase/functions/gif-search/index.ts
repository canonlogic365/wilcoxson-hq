import { limit, requireUser, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError, readJson, str } from "../_shared/http.ts";
import { GIF_LIMIT_PER_HOUR, GIF_WINDOW_SECONDS, isAllowedGifUrl } from "../_shared/policy.ts";

type GifHit = { id: string; preview: string; url: string; alt: string };

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const user = await requireUser(req);
    if (!user) return bad("Sign in first.", 401);
    const admin = service();
    const { data: profile } = await admin
      .from("profiles")
      .select("role, removed_at")
      .eq("id", user.id)
      .maybeSingle();
    if (!profile || profile.removed_at || (profile.role !== "owner" && profile.role !== "member")) {
      return bad("Members only.", 403);
    }
    const allowed = await limit(admin, `gif:${user.id}`, GIF_LIMIT_PER_HOUR, GIF_WINDOW_SECONDS);
    if (!allowed) return bad("The GIF picker needs a short break. Try again in a little while.", 429);

    const body = await readJson(req);
    const query = str(body.query).trim().slice(0, 40);
    const giphy = (Deno.env.get("GIPHY_API_KEY") ?? "").trim();
    const tenor = (Deno.env.get("TENOR_API_KEY") ?? "").trim();
    const hits = giphy
      ? await searchGiphy(giphy, query)
      : tenor
        ? await searchTenor(tenor, query)
        : null;
    if (!hits) return bad("The GIF picker isn't connected yet. Add a Giphy or Tenor key.", 503);
    return json({ results: hits.filter((hit) => isAllowedGifUrl(hit.url) && isAllowedGifUrl(hit.preview)) });
  } catch (error) {
    return bad(publicError(error), 400);
  }
});

async function searchGiphy(key: string, query: string): Promise<GifHit[]> {
  const url = new URL(query ? "https://api.giphy.com/v1/gifs/search" : "https://api.giphy.com/v1/gifs/trending");
  url.searchParams.set("api_key", key);
  url.searchParams.set("limit", "20");
  url.searchParams.set("rating", "pg");
  url.searchParams.set("lang", "en");
  if (query) url.searchParams.set("q", query);
  const response = await fetch(url);
  if (!response.ok) throw new Error("The GIF picker couldn't load. Try again.");
  const payload = await response.json();
  const rows = Array.isArray(payload.data) ? payload.data : [];
  return rows.flatMap((item: Record<string, unknown>) => {
    const images = (item.images ?? {}) as Record<string, { url?: string }>;
    const preview = images.fixed_width?.url || images.downsized?.url || "";
    const full = images.downsized?.url || preview;
    if (!preview || !full) return [];
    return [{
      id: String(item.id ?? full),
      preview,
      url: full,
      alt: String(item.title ?? "GIF"),
    }];
  });
}

async function searchTenor(key: string, query: string): Promise<GifHit[]> {
  const url = new URL(query ? "https://tenor.googleapis.com/v2/search" : "https://tenor.googleapis.com/v2/featured");
  url.searchParams.set("key", key);
  url.searchParams.set("limit", "20");
  url.searchParams.set("media_filter", "tinygif,gif");
  url.searchParams.set("contentfilter", "medium");
  if (query) url.searchParams.set("q", query);
  const response = await fetch(url);
  if (!response.ok) throw new Error("The GIF picker couldn't load. Try again.");
  const payload = await response.json();
  const rows = Array.isArray(payload.results) ? payload.results : [];
  return rows.flatMap((item: Record<string, unknown>) => {
    const formats = (item.media_formats ?? {}) as Record<string, { url?: string }>;
    const full = formats.gif?.url || "";
    const preview = formats.tinygif?.url || full;
    if (!preview || !full) return [];
    return [{
      id: String(item.id ?? full),
      preview,
      url: full,
      alt: String(item.content_description ?? "GIF"),
    }];
  });
}
