import { requireUser, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError, readJson, str } from "../_shared/http.ts";
import { syntheticEmail, validateRecoveryEmail } from "../_shared/policy.ts";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const user = await requireUser(req);
    if (!user) return bad("Sign in first.", 401);
    const parsed = validateRecoveryEmail(str((await readJson(req)).email));
    if (!parsed.ok) return bad(parsed.reason);

    const admin = service();
    const { data: profile } = await admin
      .from("profiles")
      .select("username, role, removed_at")
      .eq("id", user.id)
      .maybeSingle();
    if (!profile || profile.removed_at || profile.role === "hq" || !profile.username) {
      return bad("Members only.", 403);
    }

    const nextEmail = parsed.email ?? syntheticEmail(profile.username);
    const { error } = await admin.auth.admin.updateUserById(user.id, {
      email: nextEmail,
      email_confirm: true,
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) return bad("That email is already used.");
      return bad("The email could not be saved.", 400);
    }
    const { error: profileError } = await admin
      .from("profiles")
      .update({ recovery_email: parsed.email })
      .eq("id", user.id);
    if (profileError) return bad("The email could not be saved.", 400);
    return json({ recoveryEmail: parsed.email });
  } catch (error) {
    return bad(publicError(error), 400);
  }
});
