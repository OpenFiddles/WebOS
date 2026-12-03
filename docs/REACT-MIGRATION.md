

## Root routing and service-worker cutover

The React build owns `/`. Legacy `/desktop` and `/desktop/*` URLs permanently redirect to `/`. Service worker v4.1 uses network-first navigation and JS/CSS/HTML requests, removes prior WebOS caches on activation, and is explicitly updated on startup so stale legacy shell documents cannot continue masking the React entry point.
