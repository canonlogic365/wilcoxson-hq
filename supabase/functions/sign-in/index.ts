import { anonClient, clientIp, limit, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError, readJson, str } from "../_shared/http.ts";
import { SIGN_IN_LIMIT, SIGN_IN_WINDOW_SECONDS, validateUsername } from "../_shared/policy.ts";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const body = await readJson(req);
    const parsed = validateUsername(str(body.username));
    const password = str(body.password);
    const username = parsed.ok ? parsed.username : str(body.username).trim().toLowerCase().slice(0, 40);
    const admin = service();
    const ip = clientIp(req);
    const byUser = await limit(admin, `signin:user:${username || "blank"}`, SIGN_IN_LIMIT, SIGN_IN_WINDOW_SECONDS);
    const byIp = await limit(admin, `signin:ip:${ip}`, SIGN_IN_LIMIT, SIGN_IN_WINDOW_SECONDS);
    if (!byUser || !byIp) return bad("Too many sign-in tries. Wait 15 minutes.", 429);
    if (!parsed.ok || password.length < 8) return bad("That username and password didn't match.");

    const { data: profile } = await admin
      .from("profiles")
      .select("id, role")
      .eq("username", parsed.username)
      .is("removed_at", null)
      .maybeSingle();
    if (!profile || profile.role === "hq") return bad("That username and password didn't match.");

    const authUser = await admin.auth.admin.getUserById(profile.id);
    const email = authUser.data.user?.email;
    if (!email) return bad("That username and password didn't match.");

    const anon = anonClient();
    const signed = await anon.auth.signInWithPassword({ email, password });
    if (signed.error || !signed.data.session) return bad("That username and password didn't match.");
    return json({
      access_token: signed.data.session.access_token,
      refresh_token: signed.data.session.refresh_token,
      expires_in: signed.data.session.expires_in ?? 3600,
      token_type: "bearer",
    });
  } catch (error) {
    return bad(publicError(error), 400);
  }
});
