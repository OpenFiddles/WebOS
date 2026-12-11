# SparkOS Supabase setup

SparkOS remains usable in local mode when Supabase is unavailable. Cloud accounts, per-user backups, guest sessions, and Chapple require the Supabase project to be configured.

## 1. Vercel environment variables

In Vercel → Project → Settings → Environment Variables, configure:

- `SUPABASE_URL` — the Supabase Project URL.
- `SUPABASE_PUBLISHABLE_KEY` — the public `sb_publishable_...` key. `SUPABASE_ANON_KEY` is supported as a legacy fallback.
- `TURNSTILE_SITE_KEY` — Cloudflare Turnstile site key.
- `TURNSTILE_SECRET_KEY` — server-only Turnstile secret used by `/api/turnstile/verify`.

Set variables for each environment you deploy, then redeploy. The browser config endpoint returns only the public Supabase key and Turnstile site key. Never expose `SUPABASE_SECRET_KEY`, `service_role`, or `TURNSTILE_SECRET_KEY` in frontend code or browser responses.

## 2. Apply the database schema

Run the complete `supabase/schema.sql` in the Supabase SQL Editor.

It creates:
- `public.webos_cloud_data` with per-user Row Level Security for cloud backups.
- `public.chapple_global_messages` with authenticated-user read and insert policies.
- A private Realtime broadcast policy and insert trigger for the `chapple:global` topic.

Do not add public or anonymous table policies. Guest users sign in through Supabase Anonymous Sign-Ins and receive an authenticated session.

## 3. Configure authentication providers

In Supabase → Authentication → Providers:
- Enable Email.
- Enable Anonymous Sign-Ins for guest mode and Chapple.
- Enable Google, Discord, GitHub, and GitLab only after configuring their OAuth credentials.

Set the Supabase Auth Site URL to:

`https://web-os-iota.vercel.app`

Add that origin to the allowed redirect URLs. For each OAuth provider, use the callback URL displayed by your Supabase project. Add preview URLs only if you intend to test OAuth on previews.

Email confirmation may remain enabled. New users may need to confirm their email before signing in.

## 4. Configure Realtime authorization

Chapple subscribes to the private topic `chapple:global`. Keep private-channel authorization enabled in Supabase Realtime settings and ensure the `realtime.messages` SELECT policy created by `schema.sql` is present.

The database trigger sends a private broadcast when a new Chapple message is inserted. The client subscribes to the same private topic and listens for the `INSERT` event. The topic and private/public setting must match.

## 5. Use SparkOS cloud features

Open SparkOS and sign in, create an account, or choose guest mode.

- Choose **Back up to cloud** for the first upload.
- Automatic sync can upload eligible preferences when enabled.
- On another device, sign in and choose **Restore from cloud**.
- Restore replaces that device's current synced preferences and virtual filesystem.

Cloud backups are limited to 8 MB per upload. Large files should be exported separately. Supabase Row Level Security protects account rows, but cloud backups are not end-to-end encrypted.

## 6. Local fallback

If environment variables are missing, Supabase cannot load, or the service is unavailable, WebOS switches to local mode. Local files and preferences remain available. A failed cloud sign-in or sync does not intentionally delete local data.
