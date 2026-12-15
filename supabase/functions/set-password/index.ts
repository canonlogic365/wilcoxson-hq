import { requireUser, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError, readJson, str } from "../_shared/http.ts";
import { validatePassword } from "../_shared/policy.ts";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const user = await requireUser(req);
    if (!user) return bad("Sign in first.", 401);
    const body = await readJson(req);
    const password = validatePassword(str(body.password));
    if (!password.ok) return bad(password.reason);
    const target = str(body.userId) || user.id;

    const admin = service();
    const { data: me } = await admin
      .from("profiles")
      .select("role, removed_at")
      .eq("id", user.id)
      .maybeSingle();
    if (!me || me.removed_at || me.role !== "owner") return bad("Only the owner can set a password.", 403);

    const { data: profile } = await admin
      .from("profiles")
      .select("role, removed_at")
      .eq("id", target)
      .maybeSingle();
    if (!profile || profile.removed_at || profile.role === "hq") return bad("That person is not a member.");

    const { error } = await admin.auth.admin.updateUserById(target, { password: str(body.password) });
    if (error) return bad("The password could not be changed.", 400);
    return json({ ok: true });
  } catch (error) {
    return bad(publicError(error), 400);
  }
});
