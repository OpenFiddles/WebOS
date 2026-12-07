# Contributing to WebOS

Bug reports, accessibility improvements, documentation, application features, and runtime fixes are welcome.

## Requirements and setup

- Node.js 24.x
- npm
- A modern browser with IndexedDB and service-worker support

```sh
git clone https://gitlab.com/openfiddles/WebOS.git
cd WebOS
npm install
npm run dev
```

The React/Vite development server runs at http://localhost:5173.

## Repository layout

- `react-front/src/shell/` — boot experience, desktop/mobile surfaces, window controls, and taskbar.
- `react-front/src/runtime/` — application registry, window integration, and Unkernel bridge.
- `react-front/src/files/` — Explorer and IndexedDB filesystem service.
- `react-front/src/` — React applications, styles, and shared frontend components.
- `archive/at/public/` — shared static assets staged into production output by the build script.
- `api/` — Vercel API endpoints for cloud configuration, Turnstile verification, health, and related services.
- `supabase/` — database schema and setup instructions.
- `apps/auth/` — separate experimental auth workspace; production login currently lives in the React boot experience.

The build script recreates `public/`. Update source in `react-front/` or `archive/at/public/`, not only generated output.

## Before changing code

1. Read the README and relevant application/runtime source.
2. Check existing GitLab issues and merge requests.
3. Keep changes focused and preserve account, filesystem, and app-registry behavior.
4. Update setup documentation when database schema, OAuth, environment variables, or permissions change.
5. Never commit Supabase secret/service-role keys, Turnstile secret keys, tokens, or personal data.

## Verification

Run the checks that match the change:

```sh
npm run typecheck
npm run build
```

The repository does not currently provide a complete automated browser test suite. A successful build is not proof that all runtime behavior works.

For UI and runtime changes, manually check:
- Login, registration, password recovery, OAuth redirect, guest mode, and local mode.
- Desktop and mobile layouts, including keyboard and touch input.
- Window open, focus, minimize, maximize, restore, and close.
- Filesystem persistence after reload and profile switching.
- Unkernel read-only, write, and delete permission paths.
- Chapple authentication, message history, and Realtime delivery.
- Browser console errors and failed network requests.

For service-worker or staged static-asset changes, update the source cache version in `archive/at/public/sw.js` when required and verify the new assets after a clean reload.

## Code guidelines

- Prefer React and TypeScript for new desktop applications and runtime features.
- Keep application registration and launch behavior in the TypeScript app runtime.
- Use browser-native APIs where practical; explain new dependencies.
- Treat data from user files, remote sites, app messages, and iframes as untrusted.
- Do not treat an iframe as a complete security boundary. Keep sandbox permissions narrow and validate messages and origins.
- Keep host capabilities behind explicit permission checks.
- Use semantic HTML, keyboard-accessible controls, visible focus indicators, and reduced-motion support.
- Be precise about browser limitations; do not claim native hardware or unrestricted host operating-system access.

## Merge request checklist

- [ ] The change has a clear purpose and scope.
- [ ] Existing account and local-data behavior is preserved.
- [ ] Relevant desktop and mobile paths were checked.
- [ ] TypeScript check and production build were run where possible.
- [ ] Manual verification steps and known limitations are documented.
- [ ] No secrets, credentials, or personal data were added.
- [ ] Documentation and service-worker cache entries were updated where needed.
