import type { ReactNode } from "react";

export type LiquidDockApp = { id: string; label: string; icon: ReactNode; onSelect: () => void };
type WebOSLiquidDockProps = { apps: LiquidDockApp[]; className?: string; bottomOffset?: number; id?: string };

export function WebOSLiquidDock({
  apps, className = "", bottomOffset = 20, id = "webos-app-dock",
}: WebOSLiquidDockProps) {
  if (!apps.length) return null;
  return (
    <nav id={id} aria-label="Pinned applications"
      className={"webos-app-dock " + className}
      style={{ bottom: bottomOffset }}>
      {apps.map(app => (
        <button key={app.id} type="button" className="DockIcon"
          aria-label={"Open " + app.label} title={app.label} onClick={app.onSelect}>
          {app.icon}
        </button>
      ))}
    </nav>
  );
}
