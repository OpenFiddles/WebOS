# WebOS Auth (Next.js)

This is the separate Next.js authentication application. Deploy it as its own Vercel project with **Root Directory** set to `apps/auth`.

Required environment variables:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or the Supabase publishable key)

Configure the Supabase Auth site URL and redirect URLs for the deployed auth origin, including `/auth/callback`. Enable only the OAuth providers configured in the Supabase dashboard.

The root WebOS Express/Vercel deployment remains independent. Set the desktop's auth destination only after the auth project has been deployed and tested; do not point the production boot flow at an unconfigured auth origin.
