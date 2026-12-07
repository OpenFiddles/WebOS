import { useState } from "react";
import { motion, useDragControls } from "framer-motion";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { LiquidGlassSurface } from "./LiquidGlassSurface";

type WebOSLiquidWindowProps = {
  title: string; children: ReactNode; initialWidth?: number; initialHeight?: number;
  className?: string; onClose?: () => void;
};

export function WebOSLiquidWindow({
  title, children, initialWidth = 680, initialHeight = 460, className = "", onClose,
}: WebOSLiquidWindowProps) {
  const [size, setSize] = useState({ width: initialWidth, height: initialHeight });
  const [dragging, setDragging] = useState(false);
  const dragControls = useDragControls();

  const startResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const resize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    setSize((current) => ({
      width: Math.max(340, Math.min(window.innerWidth - 24, current.width + event.movementX)),
      height: Math.max(220, Math.min(window.innerHeight - 80, current.height + event.movementY)),
    }));
  };

  return (
    <motion.div drag dragControls={dragControls} dragListener={false} dragMomentum dragElastic={0.12}
      whileDrag={{ scale: 1.008 }}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => setDragging(false)}
      transition={{ type: "spring", stiffness: 280, damping: 22, mass: 0.8 }}
      className={"fixed left-1/2 top-1/2 z-[10040] -translate-x-1/2 -translate-y-1/2 " + className}
      style={{ width: size.width, height: size.height, maxWidth: "calc(100vw - 24px)", maxHeight: "calc(100dvh - 32px)" }}>
      <LiquidGlassSurface className="h-full w-full rounded-2xl" membraneClassName="rounded-2xl"
        contentClassName="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl" droplet refraction={dragging}>
        <header className="flex h-12 shrink-0 cursor-grab items-center justify-between border-b border-white/15 px-4 text-sm font-semibold text-white active:cursor-grabbing"
          onPointerDown={(event) => dragControls.start(event.nativeEvent)}>
          <span className="flex min-w-0 items-center gap-2 truncate">
            <span className="flex gap-1" aria-hidden="true">
              <i className="h-2 w-2 rounded-full bg-rose-300" /><i className="h-2 w-2 rounded-full bg-amber-200" /><i className="h-2 w-2 rounded-full bg-emerald-300" />
            </span>
            {title}
          </span>
          {onClose && <button type="button" aria-label="Close window" onPointerDown={(event) => event.stopPropagation()}
            onClick={onClose} className="grid h-7 w-7 place-items-center rounded-lg text-white/80 hover:bg-white/15">×</button>}
        </header>
        <div className="min-h-0 flex-1 overflow-auto p-4 text-white">{children}</div>
        <button type="button" aria-label="Resize application window" onPointerDown={startResize}
          onPointerMove={resize}
          onPointerUp={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
          onPointerCancel={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
          className="absolute bottom-1 right-1 z-20 h-5 w-5 cursor-nwse-resize rounded-br-xl text-white/60 before:absolute before:bottom-1 before:right-1 before:h-2 before:w-2 before:border-b before:border-r before:border-white/70" />
      </LiquidGlassSurface>
    </motion.div>
  );
}
