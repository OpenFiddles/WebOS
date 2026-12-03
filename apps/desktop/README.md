# WebOS React Desktop

React + Vite migration workspace. Development: `npm run dev:desktop`. Build: `npm run build:desktop`.

The production build is emitted to `public/desktop/` so the existing Express static server can serve it at `/desktop/`. This is currently a migration preview shell, not a replacement for the established desktop runtime. Migrate one subsystem at a time and preserve existing filesystem, window-manager, offline, PWA, and Unkernel contracts.
