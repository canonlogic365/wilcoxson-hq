import { requireUser, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError } from "../_shared/http.ts";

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
    const publicKey = (Deno.env.get("VAPID_PUBLIC_KEY") ?? "").trim();
    if (!publicKey) return bad("Push isn't set up yet. The owner still needs to add the VAPID keys.", 503);
    return json({ publicKey });
  } catch (error) {
    return bad(publicError(error), 400);
  }
});
