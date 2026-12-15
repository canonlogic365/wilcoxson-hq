import { clientIp, limit, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError } from "../_shared/http.ts";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const admin = service();
    const allowed = await limit(admin, `status:${clientIp(req)}`, 60, 60);
    if (!allowed) return bad("Too many requests. Wait a minute and try again.", 429);
    const { count, error } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .in("role", ["owner", "member"])
      .is("removed_at", null);
    if (error) return bad("The porch isn't ready yet. Run the SQL from SETUP.md.", 503);
    return json({ needsOwner: (count ?? 0) === 0 });
  } catch (error) {
    return bad(publicError(error), 400);
  }
});
