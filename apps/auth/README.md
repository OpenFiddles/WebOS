# SparkOS Auth (Next.js)

Deploy this as its own Vercel project with **Root Directory** set to `apps/auth`.

Required environment variables:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or the Supabase publishable key)
- `NEXT_PUBLIC_WEBOS_DESKTOP_URL` (the trusted WebOS desktop destination)

Configure the Supabase Auth site URL and redirect URLs for the deployed auth origin, including `/auth/callback`. Enable only OAuth providers configured in the Supabase dashboard.

After deployment, add the auth origin to Supabase's allowed redirect URLs and configure the WebOS boot/login handoff to use this service. Do not expose a Supabase service-role key in any `NEXT_PUBLIC_*` variable.

The existing Express/Vercel deployment remains independent. Do not route production users to this app until its deployment and provider configuration have been tested.
