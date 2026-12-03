# WebOS framework migration

## Product architecture

- **React + Vite**: desktop and mobile UI, app surfaces, reusable components, and client-side routing.
- **Next.js**: account/login application and lightweight server-side account/API endpoints. Deploy `apps/auth` as a separate Vercel project (root directory `apps/auth`) so it cannot change the existing Express runtime until it has been independently verified.
- **Express / Node.js**: existing API and static delivery remain in place during migration. Do not move long-running Linux, WISP, or browser-like workloads into short-lived serverless handlers.
- **Unkernel**: independent Linux runtime and networking. It must not depend on React or the WebOS UI API.
- **Static fallback**: `/static/` remains available as a recovery path. Existing root-level public assets are deliberately retained because the runtime uses absolute paths such as `/html/`, `/css/`, and `/js/`.

## Workspaces

The repository uses npm workspaces:
- `apps/desktop` — React + Vite; build output goes to `public/desktop/`.
- `apps/auth` — Next.js authentication app; the existing production Supabase login remains authoritative.
- `packages/icons` — central typed icon components, backed by Lucide.

Commands:
- `npm run dev:desktop`
- `npm run build:desktop`
- `npm run dev:auth`
- `npm run build:auth`

## Migration strategy

The migration is feature-preserving and incremental. The old HTML/CSS/JS runtime is the reference implementation until each React subsystem has equivalent behavior and passes browser/device testing.

1. **Desktop entry and parity bridge** — React owns the `/desktop/` entry while the existing boot, login, desktop, and application runtime are hosted intact. This avoids presenting an incomplete React mock as the operating system.
2. **Desktop shell** — migrate desktop icons, wallpaper/appearance, taskbar, dock, launcher, clock/calendar popover, notifications, power/session controls, and workspace switching.
3. **Window manager** — migrate window creation, focus, drag, resize, maximize, minimize, close, task buttons, mobile behavior, and workspace assignment.
4. **Platform services** — migrate app registry, filesystem, IndexedDB storage, cloud sync, permissions, device capabilities, notifications, and host-file bridge.
5. **Applications** — migrate individual applications only after the shared window and service contracts are stable. Unkernel remains independently runnable and networked.

### Compatibility requirements

- Preserve the existing boot and Supabase login flow.
- Preserve same-origin `/api` contracts and existing CloudSync initialization.
- Preserve file-open and Web Share Target delivery through `WEBOS_HOST_FILES`.
- Preserve the service worker and offline behavior.
- Preserve existing absolute asset paths under `/html/`, `/css/`, `/js/`, and `/images/`.
- Keep application iframes isolated according to their existing sandbox contract.
- Keep Unkernel independent of React and WebOS UI APIs.
- Do not move long-running Linux, WISP, or browser-like workloads into Vercel serverless functions.
- Do not redirect production `/` to React until feature parity and browser/device tests are complete.

## Current status

- The React desktop now hosts the existing boot/auth/runtime as a full-viewport compatibility bridge at `/desktop/`. This restores the real WebOS desktop experience while React migration proceeds.
- The old runtime remains authoritative for desktop features; no feature parity is claimed for the React-native implementation yet.
- The next implementation phase is the React desktop shell, beginning with desktop surface/shortcuts, taskbar, dock, launcher, and clock, while retaining the compatibility bridge as a fallback.
