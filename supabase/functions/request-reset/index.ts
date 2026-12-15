import { anonClient, clientIp, limit, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError, readJson, str } from "../_shared/http.ts";
import { SIGN_IN_LIMIT, SIGN_IN_WINDOW_SECONDS, allowedRedirect, validateUsername } from "../_shared/policy.ts";

const fallbackRedirect = "https://canonlogic365.github.io/wilcoxson-hq/";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const body = await readJson(req);
    const parsed = validateUsername(str(body.username));
    const admin = service();
    const allowed = await limit(
      admin,
      `reset:${clientIp(req)}:${parsed.ok ? parsed.username : "invalid"}`,
      SIGN_IN_LIMIT,
      SIGN_IN_WINDOW_SECONDS,
    );
    if (!allowed) return bad("Too many reset tries. Wait 15 minutes.", 429);
    if (!parsed.ok) return bad("No member uses that username.");

    const { data: profile } = await admin
      .from("profiles")
      .select("id, role, recovery_email")
      .eq("username", parsed.username)
      .is("removed_at", null)
      .maybeSingle();
    if (!profile || profile.role === "hq") return bad("No member uses that username.");

    const authUser = await admin.auth.admin.getUserById(profile.id);
    const email = authUser.data.user?.email ?? "";
    if (!email || email.endsWith("@members.wilcoxson.hq") || !profile.recovery_email) {
      return bad("No email is saved for that username. Ask the owner to set a new password.");
    }

    const requested = str(body.redirectTo);
    const redirectTo = allowedRedirect(requested) ? requested : fallbackRedirect;
    const anon = anonClient();
    const { error } = await anon.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) return bad("The reset email could not be sent. Try again in a few minutes.", 503);
    return json({ message: "A reset link is on the way. Check that inbox." });
  } catch (error) {
    return bad(publicError(error), 400);
  }
});
