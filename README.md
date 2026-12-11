# SparkOS

> **A literal OS in the browser.** A React-based desktop environment with an integrated Linux guest.

- **Production:** https://web-os-iota.vercel.app
- **GitLab:** https://gitlab.com/openfiddles/WebOS
- **Organization:** OpenFiddles
- **License:** GNU GPL v3.0 or later

SparkOS provides a desktop-style computing environment inside a modern browser. It combines a React/TypeScript shell, a window manager, a persistent virtual filesystem, built-in applications, a developer platform, and an independently running Unkernel Linux environment.

## Architecture

- **Frontend:** React 19, TypeScript, and Vite in **react-front/**.
- **Desktop runtime:** **react-front/src/shell/** and **react-front/src/runtime/AppRuntime.ts**.
- **Authentication:** Production login is BootExperience.tsx, using the CloudSync bridge in **archive/at/public/js/os/desktop/CloudSync.js**. The separate apps/auth workspace is experimental and is not the production login route.
- **Filesystem:** FilesystemService.ts stores per-profile files in IndexedDB. Explorer exposes Home, Documents, Downloads, Linux, Pictures, Music, Videos, and Trash.
- **Unkernel:** A separate Debian Linux guest with its own runtime and networking. SparkOS filesystem access is optional and permission-controlled; Unkernel is not restricted to the WebOS application API.
- **Linux file bridge:** With permission, Unkernel's /mnt/webos mount maps directly to Explorer's /Linux folder. Both sides use the same IndexedDB-backed files; there is no separate periodic sync job.
- **Cloud:** Supabase provides accounts, per-user cloud backups, and Chapple global chat. See **supabase/schema.sql** and **supabase/SETUP.md**. Stale guest accounts are pruned daily; see **docs/ANONYMOUS-USER-RETENTION.md**.
- **Deployment:** Vercel serves the built frontend from **public/** and API endpoints from **api/**.

## Features

### Desktop and mobile
- Email/password authentication, registration, password recovery, OAuth, guest sessions, and local mode.
- Draggable, resizable, minimizable, maximizable, and restorable application windows.
- Launcher, desktop shortcuts, dock, taskbar, notifications, and mobile app drawer.
- Dedicated touch-first mobile shell and responsive desktop layout.
- Themes, accent colors, wallpapers, window styling, and reduced-motion support.

### Applications
- **Files:** IndexedDB folders, file import/export, text editing, previews, search, sorting, Trash, and backups.
- **Notes and Calendar:** React applications with local persistence.
- **Paint:** Canvas drawing, pen, eraser, undo, PNG export, and save directly to Explorer's Pictures folder.
- **Chapple:** Global chat using Supabase and private Realtime broadcasts.
- **App Creator:** Create, install, export, and import SparkOS application packages.
- **WASM Lab:** Inspect and validate .wasm binaries, compile .wat source, save modules, and inspect installed packages.
- **App Manager:** View registered apps and uninstall user-installed packages.
- **Calculator, Settings, Task Manager, System Monitor, and Unkernel Linux.**

### Unkernel Linux
Unkernel runs separately from the SparkOS UI and has its own guest environment. The optional WebOS filesystem mount is a permissioned bridge, not a replacement for Linux's own filesystem. Read, write, and delete permissions are requested separately. Guest applications run independently of the SparkOS app registry.

## Requirements

- Node.js **24.x**
- npm
- A modern browser with JavaScript, IndexedDB, and service-worker support

## Local development

    git clone https://gitlab.com/openfiddles/WebOS.git
    cd WebOS
    npm install
    npm run dev

Vite starts the React frontend at http://localhost:5173.

| Command | Purpose |
|---|---|
| npm run dev | Start the React/Vite development server |
| npm run typecheck | Run TypeScript without emitting files |
| npm run build | Build the frontend and verify production output |
| npm run preview | Preview the build on port 4173 |
| npm run dev:auth | Run the separate experimental auth workspace |

## Production build

The root build command runs scripts/build-frontend.mjs. It stages shared static assets from archive/at/public, excludes retired desktop HTML entrypoints, runs the React TypeScript check, builds with Vite, and verifies required PWA assets in public/.

The build script recreates public/. Edit React code in react-front/src/ and shared legacy assets in archive/at/public/; do not make source changes only in generated output.

The WASM package executor is currently retained as a compatibility bridge at archive/at/public/js/os/desktop/WASMRuntime.js; the React TypeScript app registry and permission/filesystem adapters connect it to the current desktop. The executor still needs a full TypeScript/worker migration.

Vercel uses vercel.json, npm install, npm run build, and the public output directory. Configure Supabase and Turnstile variables as described in Supabase setup.

## Public pages

- /page/index.html — SparkOS landing page.
- /page/what_is.html — SparkOS overview.

## Security and limitations

SparkOS runs inside the browser sandbox; it is not a native host operating system and does not have unrestricted access to host hardware. Browser APIs are capability- and permission-dependent. Unkernel is also constrained by the browser environment and available WebAssembly/networking capabilities.

The app permission API is a cooperative consent layer, not a security sandbox. JavaScript application handlers execute in the WebOS page context and can access page-origin capabilities; install JavaScript packages only from sources you trust. A sandboxed app execution model is still needed for untrusted third-party apps.

Never expose Supabase secret/service-role keys or the Turnstile secret in frontend code. Cloud backups are protected by Supabase Row Level Security but are not end-to-end encrypted. Browser storage can be cleared or evicted; export important local files regularly.

See CONTRIBUTING.md for development and verification guidance.


> **Branding note:** SparkOS is the current product name. The existing GitLab project slug, Vercel hostname, legacy `WebOS` runtime globals, and `/mnt/webos` guest mount are retained for compatibility until separately migrated.
