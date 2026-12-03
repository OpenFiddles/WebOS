# WebOS Vercel build

The existing WebOS production deployment stays on one Vercel project and one origin.

## What the build does

Run `npm run build` (or `npm run vercel-build`):

1. Checks that the existing Node server, HTML boot/login entry, and Supabase cloud bootstrap are present.
2. Builds the React/Vite desktop into `public/desktop/`.
3. Verifies the Vite manifest exists and is valid.
4. Leaves the existing `public/` HTML/CSS/JS runtime and Supabase login flow in place.

Vercel then uses `vercel.json` to package `server.js` as the Node runtime and include `public/**`. The existing `/api/cloud/config` endpoint continues to provide the Supabase URL and public anon/publishable key to the existing login flow.

## Vercel project settings

- Root Directory: repository root
- Framework Preset: Other
- Build Command: `npm run vercel-build` (also configured in `vercel.json`)
- Node.js: 20 or newer
- Output Directory: leave unset; the Node builder owns the deployment output.

Pushes to the connected production branch trigger Vercel's normal build and deployment. No separate auth Vercel project is required.

## Supabase environment variables

Keep the existing Vercel environment variables:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY` or `SUPABASE_PUBLISHABLE_KEY`
- `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` when Turnstile is enabled
- `TURNSTILE_ALLOWED_HOSTNAMES` when hostname restriction is used

Never expose a Supabase service-role key in browser-visible variables.

## Important

The Next.js app under `apps/auth` is an experimental, separate auth UI scaffold. It is deliberately not part of this production build because WebOS already has a working same-origin Supabase login in its existing HTML boot flow. Do not switch production users to that scaffold until a deliberate migration replaces the existing flow and is tested.
