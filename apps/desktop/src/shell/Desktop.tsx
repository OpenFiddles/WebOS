import { useEffect, useRef } from "react";
import "../styles.css";

/**
 * Compatibility host for the feature-preserving WebOS desktop migration.
 *
 * The legacy boot/auth/runtime remains authoritative while React takes over
 * the outer desktop entry. This keeps every existing app, window, storage,
 * permissions, and Unkernel integration working during subsystem migration.
 */
export function Desktop() {
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;

    let active = true;
    const queuedFiles: File[] = [];

    const deliverFiles = () => {
      if (!active || !frame.contentWindow || queuedFiles.length === 0) return;
      try {
        if (!frame.contentWindow.location.pathname.endsWith("/DisplayManager_PopIT.html")) return;
        frame.contentWindow.postMessage({ type: "WEBOS_HOST_FILES", files: queuedFiles }, window.location.origin);
        queuedFiles.length = 0;
      } catch {
        // The boot/auth page may still be navigating. Its next load retries delivery.
      }
    };

    frame.addEventListener("load", deliverFiles);

    if ("launchQueue" in window && typeof window.launchQueue?.setConsumer === "function") {
      window.launchQueue.setConsumer(async (params: LaunchParams) => {
        const files: File[] = [];
        for (const handle of params.files ?? []) {
          try {
            files.push(await handle.getFile());
          } catch (error) {
            console.warn("WebOS could not read a launched file", error);
          }
        }
        if (active && files.length) {
          queuedFiles.push(...files);
          deliverFiles();
        }
      });
    }

    const share = new URLSearchParams(window.location.search);
    if (share.has("title") || share.has("text") || share.has("url")) {
      const content = [
        "Title: " + (share.get("title") || ""),
        "",
        share.get("text") || "",
        share.get("url") || "",
      ].filter(Boolean).join("\n");
      queuedFiles.push(new File([content], "Shared-content.txt", { type: "text/plain" }));
      window.history.replaceState({}, "", window.location.pathname);
    }

    // Set the source after registering the load listener so queued file delivery
    // cannot miss the first boot/auth navigation.
    frame.src = "/html/BootScreen_popcorn.html";

    return () => {
      active = false;
      frame.removeEventListener("load", deliverFiles);
    };
  }, []);

  return (
    <main className="webos-runtime-host" aria-label="WebOS desktop">
      <iframe
        ref={frameRef}
        className="webos-runtime-frame"
        title="WebOS boot, account gateway, and desktop"
        allow="fullscreen"
        allowFullScreen
        scrolling="no"
      />
    </main>
  );
}

type LaunchParams = {
  files?: Array<{ getFile: () => Promise<File> }>;
};

declare global {
  interface Window {
    launchQueue?: {
      setConsumer: (consumer: (params: LaunchParams) => void | Promise<void>) => void;
    };
  }
}
