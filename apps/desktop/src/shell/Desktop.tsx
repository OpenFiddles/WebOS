import { useEffect } from "react";
import "../styles.css";

/**
 * Safe migration handoff.
 *
 * The previous iframe wrapper left the legacy boot/runtime embedded inside
 * another document. Keep the React route as a temporary entry point, but run
 * the established WebOS boot and desktop as the top-level same-origin page.
 * This preserves the legacy runtime's full browser APIs and navigation flow.
 */
export function Desktop() {
  useEffect(() => {
    const destination = new URL("/html/BootScreen_popcorn.html", window.location.origin);
    const incoming = new URLSearchParams(window.location.search);

    // Preserve supported share-target fields through the boot handoff.
    for (const key of ["title", "text", "url"]) {
      const value = incoming.get(key);
      if (value) destination.searchParams.set(key, value);
    }

    window.location.replace(destination.pathname + destination.search);
  }, []);

  return (
    <main className="webos-runtime-host" aria-live="polite" aria-label="Starting WebOS">
      <section className="webos-runtime-start">
        <div className="webos-runtime-brand">WebOS</div>
        <p>Starting your desktop…</p>
        <a href="/html/BootScreen_popcorn.html">Continue to WebOS</a>
      </section>
    </main>
  );
}
