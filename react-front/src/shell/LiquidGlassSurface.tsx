import { useRef } from "react";
import { motion, useMotionValue, useSpring } from "framer-motion";
import type { HTMLAttributes, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { useExperimentalSettings } from "../settings/ExperimentalSettingsContext";

const SPRING = { stiffness: 280, damping: 22, mass: 0.8 };
type LiquidGlassSurfaceProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  children: ReactNode;
  membraneClassName?: string;
  contentClassName?: string;
  droplet?: boolean;
  refraction?: boolean;
};

export function LiquidGlassSurface({
  children, className = "", membraneClassName = "", contentClassName = "", droplet = true, refraction = false,
  onPointerMove, onPointerLeave, ...props
}: LiquidGlassSurfaceProps) {
  const { settings } = useExperimentalSettings();
  const boundsRef = useRef<HTMLDivElement>(null);
  const x = useSpring(useMotionValue(0), SPRING);
  const y = useSpring(useMotionValue(0), SPRING);
  const scaleX = useSpring(useMotionValue(1), SPRING);
  const scaleY = useSpring(useMotionValue(1), SPRING);
  const opacity = useSpring(useMotionValue(0), SPRING);

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    onPointerMove?.(event);
    if (!settings.enabled || !settings.magneticDroplet || !droplet || event.pointerType === "touch") return;
    const boundsElement = boundsRef.current;
    if (!boundsElement) return;
    const bounds = boundsElement.getBoundingClientRect();
    const px = event.clientX - bounds.left;
    const py = event.clientY - bounds.top;
    const threshold = 30 + settings.viscosity * 0.6;
    let targetX = px;
    let targetY = py;
    let stretch = false;
    const targets = Array.from(boundsElement.querySelectorAll<HTMLElement>("[data-liquid-target]"));
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const target of targets) {
      const rect = target.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const distance = Math.hypot(event.clientX - cx, event.clientY - cy);
      if (distance < nearestDistance && distance < threshold) {
        nearestDistance = distance;
        targetX = cx - bounds.left;
        targetY = cy - bounds.top;
        stretch = true;
      }
    }
    x.set(targetX); y.set(targetY);
    scaleX.set(stretch ? 1.55 : 1); scaleY.set(stretch ? 0.72 : 1);
    opacity.set(1);
  };

  const handlePointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(event);
    opacity.set(0); scaleX.set(0.75); scaleY.set(0.75);
  };

  return (
    <div {...props} ref={boundsRef} className={"relative isolate " + className}
      onPointerMove={handlePointerMove} onPointerLeave={handlePointerLeave}>
      <div aria-hidden="true"
        className={"pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] " +
          (settings.enabled
            ? "border border-white/40 bg-white/15 shadow-[inset_0_2px_12px_rgba(255,255,255,0.65),inset_0_-6px_18px_rgba(0,0,0,0.25),0_16px_40px_rgba(0,0,0,0.3)] backdrop-blur-2xl backdrop-saturate-150 "
            : "border border-white/20 bg-white/10 shadow-lg backdrop-blur-md ") + membraneClassName}
        style={{ filter: settings.enabled ? (refraction ? "url(#webos-chromatic-refraction)" : "url(#webos-liquid-glass)") : "none" }}>
        <div className="absolute inset-0 rounded-[inherit] bg-gradient-to-br from-white/25 via-white/[0.025] to-transparent" />
        <div className="absolute inset-x-[8%] top-0 h-px bg-gradient-to-r from-transparent via-white/70 to-transparent" />
      </div>
      {settings.enabled && settings.magneticDroplet && droplet && (
        <motion.div aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 z-[5] h-7 w-7 rounded-full border border-white/55 bg-white/25 shadow-[0_0_24px_rgba(180,225,255,0.35),inset_0_1px_7px_rgba(255,255,255,0.75)] backdrop-blur-xl"
          style={{ x, y, scaleX, scaleY, opacity, marginLeft: -14, marginTop: -14, filter: "url(#webos-chromatic-refraction)" }} />
      )}
      <div className={"relative z-10 " + contentClassName}>{children}</div>
    </div>
  );
}
