import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Grid2X2, LockKeyhole, LogOut, Moon, Power, RotateCw, SearchX } from "lucide-react";
import { AdaptiveExperience } from "./AdaptiveExperience";
import { AppGlyph } from "./AppGlyph";
import { WindowTaskbar } from "./WindowTaskbar";
import { WindowRuntime } from "./WindowRuntime";
import { WorkspaceSwitcher, initializeWorkspaces } from "./WorkspaceManager";
import { NotificationCenter } from "./NotificationCenter";
import { WebOSLiquidDock } from "./WebOSLiquidDock";
import { WebOSLiquidBackground } from "./WebOSLiquidBackground";
import { PermissionPrompt } from "./PermissionPrompt";
import "./PermissionPrompt.css";

type AppDefinition = { id: string; name?: string; description?: string; icon?: string; dock?: boolean; category?: string; linuxApp?: boolean; instanceId?: string; desktopFile?: string; exec?: string; terminal?: boolean };
type DesktopSurfaceProps = { runtimeReady: boolean; bootError: string };
declare global {
  interface Window {
    closeLauncher?: () => void;
    openLauncher?: () => void;
    WebOSLock?: { isConfigured?: () => boolean; lock?: () => boolean };
  }
}
const RECENT_KEY = "webos-launcher-recent-v1";

export function DesktopSurface({ runtimeReady, bootError }: DesktopSurfaceProps) {
  const [apps, setApps] = useState<AppDefinition[]>([]);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const launcherRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [recent, setRecent] = useState<string[]>([]);
  const [powerOpen, setPowerOpen] = useState(false);
  const [sleeping, setSleeping] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const closeLauncher = useCallback(() => {
    const launcher = launcherRef.current;
    if (launcher?.contains(document.activeElement)) {
      document.getElementById("open-launcher")?.focus({ preventScroll: true });
    }
    setLauncherOpen(false);
  }, []);
  const openLauncher = useCallback(() => setLauncherOpen(true), []);

  useEffect(() => {
    if (launcherRef.current) launcherRef.current.inert = !launcherOpen;
  }, [launcherOpen, closeLauncher, openLauncher]);

  useEffect(() => { initializeWorkspaces(); }, []);

  useEffect(() => {
    if (!runtimeReady || localStorage.getItem("webos-migration-guide-seen-v1")) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const result = window.WebOSAppRegistry?.launch("migration-guide");
      const markSeen = () => {
        if (!cancelled && result) {
          try { localStorage.setItem("webos-migration-guide-seen-v1", "1"); }
          catch { /* Keep onboarding retryable when storage is unavailable. */ }
        }
      };
      if (result && typeof (result as Promise<unknown>).then === "function") {
        (result as Promise<unknown>).then(value => { if (value) markSeen(); }).catch(() => {});
      } else markSeen();
    }, 700);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [runtimeReady]);

  useEffect(() => {
    window.closeLauncher = closeLauncher;
    window.openLauncher = openLauncher;
    return () => {
      if (window.closeLauncher === closeLauncher) delete window.closeLauncher;
      if (window.openLauncher === openLauncher) delete window.openLauncher;
    };
  }, [closeLauncher, openLauncher]);

  useEffect(() => {
    const refresh = () => setApps(window.WebOSAppRegistry?.all?.() || []);
    window.addEventListener("webos:apps-changed", refresh);
    refresh();
    try {
      const saved = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
      if (Array.isArray(saved)) setRecent(saved.filter((x): x is string => typeof x === "string").slice(0, 20));
    } catch { /* Ignore invalid local launcher history. */ }
    return () => window.removeEventListener("webos:apps-changed", refresh);
  }, [runtimeReady]);

  useEffect(() => {
    if (!powerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("#power-toggle,.webos-power-menu")) return;
      setPowerOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPowerOpen(false);
        document.getElementById("power-toggle")?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [powerOpen]);

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if (event.key === "Escape" && launcherOpen) {
        event.preventDefault();
        closeLauncher();
      }
      if ((event.ctrlKey || event.metaKey) && event.code === "Space") {
        event.preventDefault();
        if (launcherOpen) closeLauncher(); else openLauncher();
      }
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !editing) {
        event.preventDefault();
        setLauncherOpen(true);
        requestAnimationFrame(() => document.getElementById("launcher-search")?.focus());
      }
    };
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [launcherOpen]);

  const visibleApps = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return apps.filter(app => {
      const matches = !term || [app.name, app.description, app.id]
        .some(value => String(value || "").toLocaleLowerCase().includes(term));
      return matches && (filter === "all" || (filter === "recent" && recent.includes(app.id)) || (filter === "linux" && (app.category === "Linux Apps" || app.linuxApp === true)));
    });
  }, [apps, filter, query, recent]);

  const launch = (id: string) => {
    const result = window.WebOSAppRegistry?.launch(id);
    setRecent(current => {
      const next = [id, ...current.filter(value => value !== id)].slice(0, 20);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* History is optional. */ }
      return next;
    });
    closeLauncher();
    return result;
  };

  return <div className="webos-react-desktop" id="webos-react-desktop" data-runtime-ready={runtimeReady}>
    <PermissionPrompt />
    <div id="Desktop">
      <WebOSLiquidBackground />
      <AdaptiveExperience />
      <header id="taskbar" role="banner">
        <div id="taskbar-left">
          <button id="open-launcher" aria-label="Open application launcher" aria-haspopup="true"
            aria-expanded={launcherOpen} aria-controls="Launcher" title="Applications" onClick={() => setLauncherOpen(value => !value)}>
            <Grid2X2 size={17} />
          </button>
          <span className="system-brand-text">SparkOS</span>
          <WorkspaceSwitcher />
        </div>
        <nav id="taskbar-apps" aria-label="Running applications"><WindowTaskbar /></nav>
        <div id="taskbar-right">
          <span className="StatusButton webos-network-status" id="network-status"
            role="status" aria-label={online ? "Network connection available" : "No network connection"}>
            <span className={"webos-network-indicator" + (online ? " is-online" : "")} aria-hidden="true" />
            {online ? "Online" : "Offline"}
          </span>
          <div className="relative">
            <button className="StatusButton" id="power-toggle" type="button" aria-label="Power and session menu"
              aria-haspopup="true" aria-expanded={powerOpen} title="Power" onClick={() => setPowerOpen(value => !value)}>
              <Power size={16} />
            </button>
            {powerOpen && <div className="webos-power-menu" role="menu" aria-label="Power and session">
              <button role="menuitem" onClick={() => {
                setPowerOpen(false);
                if (window.WebOSLock?.isConfigured?.()) window.WebOSLock.lock?.();
                else window.dispatchEvent(new CustomEvent("webos:lock-unconfigured"));
              }}><LockKeyhole size={15} />Lock session</button>
              <button role="menuitem" onClick={() => { setPowerOpen(false); setSleeping(true); }}>
                <Moon size={15} />Sleep
              </button>
              <button role="menuitem" onClick={() => { setPowerOpen(false); location.reload(); }}>
                <RotateCw size={15} />Reload SparkOS
              </button>
              <div className="webos-power-divider" />
              <button className="is-danger" role="menuitem" onClick={async () => {
                setPowerOpen(false);
                try {
                  await (window.WebOSCloud as unknown as { signOut?: () => Promise<void> })?.signOut?.();
                } finally {
                  sessionStorage.removeItem("webos-session");
                  location.reload();
                }
              }}><LogOut size={15} />Sign out</button>
            </div>}
          </div>
          <NotificationCenter />
          <time className="StatusButton" id="clock" title="System calendar time" />
        </div>
      </header>

      <main id="window-workspace" aria-label="Desktop workspace" />
      <WindowRuntime />
      <WebOSLiquidDock id="dock" className="webos-live-dock" bottomOffset={52}
        apps={apps.filter(app => app.dock).map(app => ({
          id: app.id, label: app.name || app.id, icon: <AppGlyph id={app.id} size={21} />,
          onSelect: () => { launch(app.id); },
        }))} />
    </div>

    <section ref={launcherRef} id="Launcher" className={"LauncherFS " + (launcherOpen ? "active" : "hidden")}
      role="dialog" aria-modal={launcherOpen} aria-label="Application launcher"
      aria-hidden={!launcherOpen} onMouseDown={event => {
        if (event.target === event.currentTarget) closeLauncher();
      }}>
      <div className="LauncherInner glass">
        <header className="LauncherHeader">
          <h1>Applications</h1>
          <kbd className="sys-shortcut-hint">Esc to close</kbd>
        </header>
        <div className="search-wrapper">
          <input className="LauncherSearch" id="launcher-search" type="search"
            placeholder="Search applications" autoComplete="off" aria-controls="launcher-grid"
            value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        <nav className="LauncherFilters" aria-label="Application history filters">
          {[["all", "All apps"], ["recent", "Recent"], ["linux", "Linux Apps"]].map(([id, label]) =>
            <button key={id} type="button" className={"LauncherFilter " + (filter === id ? "active" : "")}
              aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
          )}
        </nav>
        <p className="LauncherCount" aria-live="polite">
          {visibleApps.length} application{visibleApps.length === 1 ? "" : "s"}
        </p>
        <div className="LauncherGrid" id="launcher-grid" role="list" aria-busy={!runtimeReady}>
          {visibleApps.map(app => <button key={app.id} className="AppIcon" type="button" data-app={app.id}
            data-search={[app.name, app.description, app.id].join(" ").toLowerCase()}
            aria-label={(app.name || app.id) + ": " + (app.description || "Open application")}
            onClick={() => launch(app.id)}>
            <strong><AppGlyph id={app.id} size={23} /></strong>
            <span>{app.name || app.id}</span>
            {app.description && <small>{app.description}</small>}
          </button>)}
          {!visibleApps.length && <div className="launcher-empty" role="status">
            <SearchX size={24} aria-hidden="true"/>
            <strong>{apps.length ? "No matching applications" : runtimeReady ? "No applications registered" : "Loading applications…"}</strong>
            <p>{apps.length ? "Try another search or switch to All apps." : "Applications will appear here when SparkOS finishes registering them."}</p>
            {(query || filter!=="all") && <button type="button" onClick={()=>{setQuery("");setFilter("all");}}>Clear search and filters</button>}
          </div>}
        </div>
      </div>
    </section>

    {sleeping && <div className="webos-sleep-screen" role="dialog" aria-modal="true" aria-label="Paused SparkOS session">
      <div className="webos-sleep-brand">SparkOS</div>
      <p>Session paused</p>
      <button onClick={() => setSleeping(false)}>Resume session</button>
    </div>}
    {!runtimeReady && <div className="webos-runtime-loading is-starting" role="status" aria-live="polite">
      <span className="webos-runtime-dot" aria-hidden="true" /><span>Starting SparkOSâ¦</span>
    </div>}
    {bootError && <div className="webos-runtime-error" role="alert">{bootError}</div>}
  </div>;
}
