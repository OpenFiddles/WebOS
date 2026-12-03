# WebOS framework migration

## Product architecture

- **React + Vite**: desktop and mobile UI, app surfaces, reusable components, and client-side routing.
- **Next.js**: account/login application and lightweight server-side account/API endpoints. Deploy `apps/auth` as a separate Vercel project (root directory `apps/auth`) so it cannot change the existing Express runtime until it has been independently verified.
- **Express / Node.js**: existing API and static delivery remain in place during migration. Do not move long-running Linux, WISP, or browser-like workloads into short-lived serverless handlers.
- **Unkernel**: independent Linux runtime and networking. It must not depend on React or the WebOS UI API.
- **Static fallback**: `/static/` opens the existing HTML/CSS/JS boot flow. Existing root-level public assets are deliberately retained because the legacy runtime uses absolute paths such as `/html/`, `/css/`, and `/js/`.

## Workspaces

The repository uses npm workspaces:
- `apps/desktop` — React + Vite; build output goes to `public/desktop/`.
- `apps/auth` — Next.js authentication app.
- `packages/icons` — central typed icon components, backed by Lucide.

Commands:
- `npm run dev:desktop`
- `npm run build:desktop`
- `npm run dev:auth`
- `npm run build:auth`

## Migration safety rules

1. Keep the current `/` boot experience unchanged until the React shell has feature parity and has passed browser/device testing.
2. Use `/desktop/` for the React migration preview; use `/static/` for the legacy HTML runtime.
3. Preserve service-worker offline caching for both runtimes. Cache the Vite HTML entry network-first so new hashed assets can be discovered after deployment.
4. Migrate one subsystem at a time: iconography and design tokens, shell, window manager, app registry, filesystem, then individual apps.
5. Keep API contracts stable while React components replace legacy DOM code.
6. Never make the desktop depend on Next.js being online. Offline/local boot must remain possible.
7. Keep secrets server-side. Supabase publishable/anon keys may be exposed to the browser; service-role keys must never be.
8. Next.js auth is a separate deployable app initially. Configure its Supabase redirect URLs and test it before changing the production login flow.
9. Browser APIs remain permission-gated and differ across Safari, Firefox, Chromium, iOS, Android, and desktop OSes. The compatibility layer must keep fallbacks.

## Current status

The React/Vite shell is an initial migration preview, not a feature-complete port. The legacy desktop, login boot flow, filesystem, service worker, and Unkernel runtime remain authoritative until their React replacements are implemented and tested.
