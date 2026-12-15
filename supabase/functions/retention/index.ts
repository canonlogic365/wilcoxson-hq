import { isServiceToken, service } from "../_shared/admin.ts";
import { bad, json, preflight, publicError } from "../_shared/http.ts";
import { isPastRetention, retentionCutoff } from "../_shared/policy.ts";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  try {
    if (!isServiceToken(req)) return bad("This cleanup can only be run by the scheduled job.", 401);
    const admin = service();
    const cutoff = retentionCutoff(new Date()).toISOString();
    const { data: rows, error } = await admin
      .from("messages")
      .select("media_path, created_at")
      .not("media_path", "is", null)
      .lt("created_at", cutoff)
      .limit(1000);
    if (error) return bad("Cleanup could not read old messages.", 500);

    const paths = (rows ?? [])
      .filter((row) => row.media_path && isPastRetention(row.created_at, new Date()))
      .map((row) => row.media_path as string);

    let removed = 0;
    for (let i = 0; i < paths.length; i += 100) {
      const slice = paths.slice(i, i + 100);
      const { error: removeError } = await admin.storage.from("media").remove(slice);
      if (removeError) return bad("Cleanup could not delete old files.", 500);
      removed += slice.length;
    }

    const swept = await admin.rpc("sweep_retention");
    if (swept.error) return bad("Cleanup could not finish the database sweep.", 500);
    return json({ ok: true, storage_removed: removed, sweep: swept.data });
  } catch (error) {
    return bad(publicError(error), 400);
  }
});
