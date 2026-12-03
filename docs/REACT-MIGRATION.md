# React frontend migration
Production source: `react-front/`. Build output: `public/`.

The build script copies the complete previous public tree from `archive/at/public/` into the output, then overlays the React/Vite root and PWA assets. This preserves old absolute asset paths and app resources while the React shell takes over the homepage.

React owns the public page, desktop DOM, PWA registration, file-launch/share-target bridge, and the initial desktop host. The existing account gateway remains in a same-origin iframe as a temporary compatibility boundary. After successful sign-in, React renders the desktop DOM and loads the established app/service modules in order. The modules can be migrated individually without breaking app contracts during this first phase.

Express has been removed from the production request path. Existing API contracts are implemented as Vercel Node.js Functions in `api/`.