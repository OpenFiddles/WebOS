

## Root routing and service-worker cutover

The React build owns `/`. Legacy `/desktop` and `/desktop/*` URLs permanently redirect to `/`. Service worker v4.1 uses network-first navigation and JS/CSS/HTML requests, removes prior WebOS caches on activation, and is explicitly updated on startup so stale legacy shell documents cannot continue masking the React entry point.

## React-owned startup and authentication

The React entry now renders the startup and account gateway directly. Supabase authentication, guest access, password reset, OAuth providers, and optional Cloudflare Turnstile run in the React UI; the old `BootScreen_popcorn.html` page is retained only in the source archive and is excluded from generated production assets. Account confirmation, OAuth, password-reset, and interface-restart redirects return to `/`.
