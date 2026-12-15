import { createHuman } from "../_shared/accounts.ts";
import { clientIp, limit, service, sha256Hex } from "../_shared/admin.ts";
import { bad, json, preflight, publicError, readJson, str } from "../_shared/http.ts";
import { inviteUsable } from "../_shared/policy.ts";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    const admin = service();
    const allowed = await limit(admin, `redeem:${clientIp(req)}`, 10, 60 * 60);
    if (!allowed) return bad("Too many tries. Wait an hour and try again.", 429);

    const body = await readJson(req);
    const token = str(body.token).trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(token)) return bad("This invite link is not valid.");

    const hash = await sha256Hex(token);
    const { data: invite, error } = await admin
      .from("invites")
      .select("id, expires_at, used_at")
      .eq("token_hash", hash)
      .maybeSingle();
    if (error) return bad("The porch isn't ready yet. Run the SQL from SETUP.md.", 503);

    const check = inviteUsable(
      invite ? { expiresAt: invite.expires_at, usedAt: invite.used_at } : null,
      new Date(),
    );
    if (!check.ok) return bad(check.reason);

    const claimed = await admin
      .from("invites")
      .update({ used_at: new Date().toISOString() })
      .eq("id", invite.id)
      .is("used_at", null)
      .select("id");
    if (claimed.error || !claimed.data?.length) return bad("This invite was already used.");

    try {
      const created = await createHuman(
        admin,
        {
          username: str(body.username),
          password: str(body.password),
          displayName: str(body.displayName),
          recoveryEmail: str(body.recoveryEmail),
        },
        "invite",
      );
      await admin.from("invites").update({ used_by: created.userId }).eq("id", invite.id);
      return json(created.session);
    } catch (error) {
      await admin.from("invites").update({ used_at: null, used_by: null }).eq("id", invite.id);
      throw error;
    }
  } catch (error) {
    return bad(publicError(error), 400);
  }
});
