import { useEffect } from "react";

/** Publishes device capabilities as lightweight CSS/data attributes; it never polls. */
export function AdaptiveExperience() {
  useEffect(() => {
    const root = document.documentElement;
    const update = () => {
      const width = window.visualViewport?.width ?? window.innerWidth;
      const height = window.visualViewport?.height ?? window.innerHeight;
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const memory = Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory || 0);
      const cores = Number(navigator.hardwareConcurrency || 0);
      const saveData = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
      const constrained = saveData || (memory > 0 && memory <= 4) || (cores > 0 && cores <= 4);
      const layout = width < 600 ? "phone" : width < 980 ? "tablet" : "desktop";
      root.dataset.sparkLayout = layout;
      root.dataset.sparkInput = coarse ? "touch" : "pointer";
      root.dataset.sparkPerformance = constrained ? "conserve" : "full";
      root.dataset.sparkMotion = reducedMotion ? "reduced" : "full";
      root.style.setProperty("--spark-viewport-width", width + "px");
      root.style.setProperty("--spark-viewport-height", height + "px");
      root.style.setProperty("--spark-safe-bottom", "env(safe-area-inset-bottom, 0px)");
    };
    const observer = new ResizeObserver(update);
    observer.observe(document.documentElement);
    const queries = ["(pointer: coarse)", "(prefers-reduced-motion: reduce)"].map(query => window.matchMedia(query));
    queries.forEach(query => query.addEventListener("change", update));
    window.visualViewport?.addEventListener("resize", update);
    update();
    return () => {
      observer.disconnect();
      queries.forEach(query => query.removeEventListener("change", update));
      window.visualViewport?.removeEventListener("resize", update);
      delete root.dataset.sparkLayout;
      delete root.dataset.sparkInput;
      delete root.dataset.sparkPerformance;
      delete root.dataset.sparkMotion;
      root.style.removeProperty("--spark-viewport-width");
      root.style.removeProperty("--spark-viewport-height");
      root.style.removeProperty("--spark-safe-bottom");
    };
  }, []);
  return null;
}
