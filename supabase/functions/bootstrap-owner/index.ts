import { createHuman } from "../_shared/accounts.ts";
import { clientIp, limit, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError, readJson, str } from "../_shared/http.ts";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const admin = service();
    const allowed = await limit(admin, `bootstrap:${clientIp(req)}`, 5, 60 * 60);
    if (!allowed) return bad("Too many tries. Wait an hour and try again.", 429);

    const { count, error } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .in("role", ["owner", "member"])
      .is("removed_at", null);
    if (error) return bad("The porch isn't ready yet. Run the SQL from SETUP.md.", 503);
    if ((count ?? 0) > 0) return bad("The owner account already exists. Sign in instead.", 409);

    const body = await readJson(req);
    const created = await createHuman(
      admin,
      {
        username: str(body.username),
        password: str(body.password),
        displayName: str(body.displayName),
        recoveryEmail: str(body.recoveryEmail),
      },
      "owner",
    );
    return json(created.session);
  } catch (error) {
    return bad(publicError(error), 400);
  }
});
