# Set up the real Wilcoxson porch

This is the live version of the family app. The sample family (Morgan, June, Cal, Priya, and Ben) is only for clicking around. Your real family shows up after these steps.

The website address, after this change is merged, is:

https://canonlogic365.github.io/wilcoxson-hq/

You can look around the sample family any time by adding `?demo=1` to that address. If the live project can't be reached, the site uses the sample family on its own and says so at the top.

## Words you'll see

- **Publishable key.** A public key that starts with `sb_publishable_`. It is already filled in. It is safe in the website. It is the new name for what used to be called the anon key.
- **Secret key.** Starts with `sb_secret_`. This one must never go in the website, in GitHub, or in a text message. It only goes into Supabase.
- **Edge Function.** A small program that runs on Supabase, not in the browser. HQ, GIFs, sign-in, and cleanup use these.

The project is already created:

- Address: `https://kfkkgbhidufnsymtirlu.supabase.co`
- Publishable key: already in `public/config.js`

You do not need to paste those again. Check the Supabase dashboard if you ever rotate the publishable key, then update that one file and push.

## 1. Turn off open sign-up

1. Open [supabase.com/dashboard](https://supabase.com/dashboard) and pick this project.
2. Go to **Authentication**, then **Sign In / Providers** (or Providers).
3. Open **Email**.
4. Turn **off** "Allow new users to sign up", if you see that switch.
5. Set the **Site URL** to `https://canonlogic365.github.io/wilcoxson-hq/`.
6. Add the same address under **Redirect URLs**. Also add `http://localhost:5173` if you will try the app on your own computer.

The database also refuses accounts that did not come from an invite. The switch above is a second lock.

## 2. Run the database setup

1. In the dashboard, open **SQL Editor**.
2. Click **New query**.
3. Open the file `supabase/migrations/20261215120000_init.sql` from this repo. Select all of it, copy, and paste it into the query box.
4. Click **Run**.

You want a success message. A yellow warning about `pg_cron` is okay. That only means the daily cleanup schedule still needs step 7.

If you run it twice by mistake, that is okay.

## 3. Get an xAI key for HQ

1. Go to [console.x.ai](https://console.x.ai/).
2. Create an API key.
3. In the same console, open **Billing** or **Limits** and set a monthly spending limit of **$10**. HQ also stops itself at $10. The console limit is a backup.

The key must only be stored as a Supabase secret named `XAI_API_KEY`. Never put it in `config.js`.

## 4. Get a free GIF key

Use either one.

**Giphy**

1. Go to [developers.giphy.com](https://developers.giphy.com/).
2. Create an app and copy the API key.
3. The secret name is `GIPHY_API_KEY`.

**Tenor**

1. Go to [developers.google.com/tenor](https://developers.google.com/tenor).
2. Create a key.
3. The secret name is `TENOR_API_KEY`.

One key is enough. Giphy is used when both are set.

## 5. Make push keys

On a computer, in a terminal:

```
npx --yes web-push generate-vapid-keys
```

You get a public key and a private key.

- Secret name `VAPID_PUBLIC_KEY` = the public key
- Secret name `VAPID_PRIVATE_KEY` = the private key
- Secret name `VAPID_SUBJECT` = `mailto:` plus your email, for example `mailto:you@example.com`

The private key never goes in GitHub.

## 6. Save the secrets and deploy the functions

Install the Supabase CLI once: [supabase.com/docs/guides/cli](https://supabase.com/docs/guides/cli).

In a terminal, from this project folder:

```
npx supabase login
npx supabase link --project-ref kfkkgbhidufnsymtirlu
npx supabase secrets set XAI_API_KEY=paste-the-xai-key
npx supabase secrets set GIPHY_API_KEY=paste-the-giphy-key
npx supabase secrets set VAPID_PUBLIC_KEY=paste-public
npx supabase secrets set VAPID_PRIVATE_KEY=paste-private
npx supabase secrets set VAPID_SUBJECT=mailto:you@example.com
npx supabase functions deploy
```

Use `TENOR_API_KEY` instead of `GIPHY_API_KEY` if you chose Tenor. Do not put quotes around the values if the tool adds them for you. Do not commit these commands with the real values filled in.

The functions use `@supabase/supabase-js` 2.120.0, which understands the `sb_publishable_` key.

If sign-in later says the server is missing credentials, the function did not receive a public key automatically. In the dashboard, open **Edge Functions**, then **Secrets**, and set `SUPABASE_ANON_KEY` to the same publishable key that is in `config.js`. Leave the secret key (`sb_secret_...`) only in Supabase's own service settings. Do not copy it here.

## 7. Delete old messages every day

Chat, photos, voice notes, and tasks older than 90 days are removed. Profile photos stay.

1. In the dashboard, open **Edge Functions**.
2. Open **retention**.
3. Add a schedule of `20 4 * * *` (that is 4:20 every morning, UTC).

You can also click **Invoke** once to run a cleanup by hand. It has to be called with the service role or secret key, which the dashboard does for you. Don't call it from the browser.

If the SQL warning about `pg_cron` did not appear, a database job is already set for the rows. The scheduled function is still the one that deletes the actual photo and voice files.

Optional backup for push, only if you want alerts even when the sender's phone dies mid-send:

1. SQL Editor, **New query**.
2. Run this, with your real secret key pasted only in the dashboard, never in GitHub:

```sql
select vault.create_secret('https://kfkkgbhidufnsymtirlu.supabase.co', 'project_url');
select vault.create_secret('paste-the-sb-secret-key', 'service_role_key');
```

Skip this if you don't want to bother. Push still works when the person who sent the message has the app open, which is the normal case.

## 8. Create the owner, then invite the family

1. Open https://canonlogic365.github.io/wilcoxson-hq/ after the site has been updated (merge the change, then wait for the Pages action to finish).
2. If you still see the sample family banner, the functions or SQL are not done yet. Finish the steps above and reload without `?demo=1`.
3. You should see **Create the owner account**. That screen only works once.
4. Pick a username and password. Add an email if you want password reset links.
5. After you're in, open **People**, tap **Invite**, and copy the link right away. It works for one person and expires in 7 days.
6. Text that link to one adult. They pick their own username and password. They cannot sign up without a link.
7. Repeat for the rest of the family. Any adult can invite. Nobody can remove the owner.

## 9. Phones and tablets

On the welcome screen there is a short guide for iPhone, Android, and Fire tablets (Silk).

- iPhone push needs the home screen icon and iOS 16.4 or newer.
- Android: Chrome, then Install app or Add to Home screen.
- Fire Silk: Add to Home. Some Fire tablets won't do push. Alerts still show while the app is open.

## 10. How you know it worked

- The yellow sample-family banner is gone.
- You do not see Morgan, June, Cal, Priya, or Ben unless those are real people you invited.
- Settings, for the owner, shows HQ usage for the month, out of $10.
- A shout, a sticker, a photo, and a task move show up on a second phone within a second or two.

## If something goes wrong

- **"The live porch isn't ready yet"** means the SQL has not been run, or the functions have not been deployed. Do steps 2 and 6.
- **"Invite limit reached"** means that person already made 5 invites in the last hour.
- **HQ says it is sitting the month out** means the $10 cap was hit. It starts again next month. Check the xAI console too.
- **No email is saved** on a reset means the owner sets a new password from Settings.
- **GIFs say they aren't connected** means the Giphy or Tenor secret is missing. Redeploy is not required after `secrets set`, but give it a minute.

HQ answers only when someone writes @HQ. It reads the rooms it has joined. Any adult can remove HQ from a room, or add it back, from the room header. The $10 cap is counted from token prices for the grok-4.3 model ($1.25 per million input tokens and $2.50 per million output tokens). If xAI changes prices, update the numbers at the top of `supabase/functions/_shared/policy.ts`. If the xAI key is missing, HQ says it is not hooked up yet instead of failing silently.

## Already running? Add the HQ assistant

If the first SQL file is already in your project, do this once:

1. Open **SQL Editor**, new query.
2. Paste `supabase/migrations/20261216120000_hq_assistant.sql` and run it.
3. A warning about `pg_cron` means reminders will not fire on a timer until that extension is on. The chat half still works.
4. Deploy the updated functions:

```
npx supabase functions deploy hq
npx supabase functions deploy hq-catchup
```

You do not need a new secret. HQ still uses `XAI_API_KEY`.

What this adds:

- HQ joins every room. Adults can take it out of a room.
- "@HQ what did I miss" summarizes that room. After 8 hours away, a catch-up card appears once and can be dismissed.
- Planning posts a note, a checklist people can tick, and tasks when a person is named.
- "@HQ remind us ..." posts in the room and sends a push when the time comes. The reminder check runs every minute. Push still uses the same alert job as chat. If you skipped the optional vault secrets in step 7, the chat reminder still appears and push waits until those secrets exist.
- Adults can mark a member account as a kid. Other adults can see what that account asked HQ, under Settings. Nothing is kept longer than 90 days.
