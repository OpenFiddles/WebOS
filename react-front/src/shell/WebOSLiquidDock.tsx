import { useState } from "react";
import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { LiquidGlassSurface } from "./LiquidGlassSurface";

export type LiquidDockApp = { id: string; label: string; icon: ReactNode; onSelect: () => void };
type WebOSLiquidDockProps = { apps: LiquidDockApp[]; className?: string; bottomOffset?: number; id?: string };

export function WebOSLiquidDock({ apps, className = "", bottomOffset = 20, id = "webos-liquid-dock" }: WebOSLiquidDockProps) {
  const [hovering, setHovering] = useState(false);
  return (
    <LiquidGlassSurface id={id} role="navigation" aria-label="Liquid application dock"
      className={"fixed left-1/2 z-[10050] -translate-x-1/2 rounded-[28px] p-2 transition-[bottom,top] duration-500 " + className}
      style={{ bottom: bottomOffset }} membraneClassName="rounded-[28px]"
      contentClassName="flex items-center gap-2" droplet refraction={hovering}
      onPointerEnter={() => setHovering(true)} onPointerLeave={() => setHovering(false)}>
      {apps.map((app) => (
        <motion.button key={app.id} type="button" data-liquid-target aria-label={"Open " + app.label}
          title={app.label} onClick={app.onSelect} whileHover={{ y: -8, scale: 1.16 }} whileTap={{ scale: 0.92 }}
          transition={{ type: "spring", stiffness: 280, damping: 22, mass: 0.8 }}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/15 bg-white/10 text-2xl text-white shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-white/80">
          {app.icon}
        </motion.button>
      ))}
    </LiquidGlassSurface>
  );
}
