import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import {
  PALETTE,
  normalizeNewAccount,
  roleForNewHuman,
  syntheticEmail,
  type AccountInput,
} from "./policy.ts";
import { anonClient } from "./admin.ts";

type Admin = SupabaseClient;

export type SessionBody = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
};

function authEmailMessage(message: string): string {
  if (/already registered|already been registered/i.test(message)) {
    return "That email is already used. Try another, or leave the email blank.";
  }
  if (/password/i.test(message)) return "Choose a different password, at least 8 characters.";
  return "The account could not be created. Check the name, password, and email.";
}

export async function createHuman(
  admin: Admin,
  input: AccountInput,
  purpose: "owner" | "invite",
): Promise<{ userId: string; email: string; session: SessionBody }> {
  const account = normalizeNewAccount(input);
  if (!account.ok) throw new Error(account.reason);

  const { data: taken } = await admin
    .from("profiles")
    .select("id")
    .eq("username", account.username)
    .is("removed_at", null)
    .maybeSingle();
  if (taken) throw new Error("That username is taken.");

  const email = account.recoveryEmail ?? syntheticEmail(account.username);
  const { count: humans } = await admin
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .in("role", ["owner", "member"])
    .is("removed_at", null);
  const role = roleForNewHuman((humans ?? 0) > 0);

  const { count: colorCount } = await admin
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .neq("role", "hq");
  const color = PALETTE[(colorCount ?? 0) % PALETTE.length];

  const { error: permitError } = await admin.from("signup_permits").insert({
    user_email: email,
    purpose,
  });
  if (permitError) throw new Error("The account could not be created.");

  let userId: string | null = null;
  let profileSaved = false;
  try {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: account.password,
      email_confirm: true,
      user_metadata: { username: account.username },
    });
    if (error || !data.user) throw new Error(authEmailMessage(error?.message ?? ""));
    userId = data.user.id;

    const { error: profileError } = await admin.from("profiles").insert({
      id: userId,
      username: account.username,
      display_name: account.displayName,
      color,
      role,
      theme: "dark",
      recovery_email: account.recoveryEmail,
    });
    if (profileError) {
      if (/duplicate|unique|already/i.test(profileError.message)) throw new Error("That username is taken.");
      throw new Error("The profile could not be saved.");
    }

    profileSaved = true;

    const anon = anonClient();
    const signed = await anon.auth.signInWithPassword({ email, password: account.password });
    if (signed.error || !signed.data.session) {
      throw new Error("The account was created, but signing in failed. Try the sign-in screen.");
    }
    return {
      userId,
      email,
      session: {
        access_token: signed.data.session.access_token,
        refresh_token: signed.data.session.refresh_token,
        expires_in: signed.data.session.expires_in ?? 3600,
        token_type: "bearer",
      },
    };
  } catch (error) {
    if (userId && !profileSaved) await admin.auth.admin.deleteUser(userId);
    if (!profileSaved) await admin.from("signup_permits").delete().eq("user_email", email);
    throw error;
  }
}
