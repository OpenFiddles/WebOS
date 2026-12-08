import "./NavigationSidebar.css";
import {useCallback,useEffect,useMemo,useState} from "react";
import { Activity, CalendarDays, Code2, Folder, HardDrive, Info, LayoutGrid, LockKeyhole, LogOut, Menu, MessageCircle, Moon, Network, Newspaper, Paintbrush, PanelLeft, Power, Puzzle, RotateCw, Settings2, Sparkles, StickyNote, TerminalSquare, Users, X } from "lucide-react";
import { AdaptiveExperience } from "./AdaptiveExperience";
import { WindowTaskbar } from "./WindowTaskbar";
import { WindowRuntime } from "./WindowRuntime";
import { WorkspaceSwitcher, initializeWorkspaces } from "./WorkspaceManager";
import { NotificationCenter } from "./NotificationCenter";
import { WebOSLiquidDock } from "./WebOSLiquidDock";
import { WebOSLiquidBackground } from "./WebOSLiquidBackground";
type AppDefinition={id:string;name?:string;description?:string;icon?:string;dock?:boolean};
type DesktopSurfaceProps={runtimeReady:boolean;bootError:string};
declare global { interface Window { closeLauncher?: () => void; openLauncher?: () => void; WebOSLock?: { isConfigured?:()=>boolean; lock?:()=>boolean } } }
const iconById:Record<string,typeof Folder>={files:Folder,paint:Paintbrush,calendar:CalendarDays,chapple:MessageCircle,notes:StickyNote,unkernel:TerminalSquare,appcreator:Puzzle,settings:Settings2,monitor:Activity,taskmanager:LayoutGrid,storage:HardDrive,network:Network,wasm:Code2,appmanager:PanelLeft,"release-log":Newspaper,"migration-guide":Sparkles,developer:Code2,about:Info};
const iconFor=(id:string,size=17)=>{const Glyph=iconById[id]||LayoutGrid;return <Glyph size={size} strokeWidth={1.8} aria-hidden="true"/>;};
const shortcuts:[string,string][]=[["files","Files"],["paint","Paint"],["calendar","Calendar"],["chapple","Chapple"],["notes","Notes"],["unkernel","Unkernel Linux"],["appcreator","App Creator"]];
const RECENT_KEY="webos-launcher-recent-v1";
export function DesktopSurface({runtimeReady,bootError}:DesktopSurfaceProps){
  const[apps,setApps]=useState<AppDefinition[]>([]);
  const[launcherOpen,setLauncherOpen]=useState(false);
  const[sidebarOpen,setSidebarOpen]=useState(false);
  const[query,setQuery]=useState("");
  const[filter,setFilter]=useState("all");
  const[recent,setRecent]=useState<string[]>([]);
  const[powerOpen,setPowerOpen]=useState(false),[sleeping,setSleeping]=useState(false);
  const closeLauncher=useCallback(()=>setLauncherOpen(false),[]);
  useEffect(()=>{initializeWorkspaces();},[]);
  useEffect(()=>{if(!runtimeReady||localStorage.getItem("webos-migration-guide-seen-v1"))return;let cancelled=false;const timer=window.setTimeout(()=>{const result=window.WebOSAppRegistry?.launch("migration-guide");const markSeen=()=>{if(!cancelled&&result){try{localStorage.setItem("webos-migration-guide-seen-v1","1");}catch{/* Keep onboarding retryable when storage is unavailable. */}}};if(result&&typeof (result as Promise<unknown>).then==="function"){(result as Promise<unknown>).then(value=>{if(value)markSeen();}).catch(()=>{});}else markSeen();},700);return()=>{cancelled=true;window.clearTimeout(timer);};},[runtimeReady]);
  useEffect(()=>{window.closeLauncher=closeLauncher;return()=>{if(window.closeLauncher===closeLauncher)delete window.closeLauncher;}},[closeLauncher]);
  useEffect(()=>{
    const refresh=()=>setApps(window.WebOSAppRegistry?.all?.()||[]);
    const onAppsChanged=()=>refresh();
    window.addEventListener("webos:apps-changed",onAppsChanged);
    refresh();
    try{const saved=JSON.parse(localStorage.getItem(RECENT_KEY)||"[]");if(Array.isArray(saved))setRecent(saved.filter((x):x is string=>typeof x==="string").slice(0,20));}catch{}
    return()=>window.removeEventListener("webos:apps-changed",onAppsChanged);
  },[runtimeReady]);
  useEffect(()=>{
    const keydown=(event:KeyboardEvent)=>{
      const target=event.target as HTMLElement|null;
      const editing=!!target&&(target.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if(event.key==="Escape"&&launcherOpen){event.preventDefault();setLauncherOpen(false);}
      if((event.ctrlKey||event.metaKey)&&event.code==="Space"){event.preventDefault();setLauncherOpen(value=>!value);}
      if(event.key==="/"&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!editing){event.preventDefault();setLauncherOpen(true);requestAnimationFrame(()=>document.getElementById("launcher-search")?.focus());}
    };
    document.addEventListener("keydown",keydown);
    return()=>document.removeEventListener("keydown",keydown);
  },[launcherOpen]);
  const visibleApps=useMemo(()=>{
    const term=query.trim().toLocaleLowerCase();
    return apps.filter(app=>{
      const matches=!term||[app.name,app.description,app.id].some(value=>String(value||"").toLocaleLowerCase().includes(term));
      const matchesFilter=filter==="all"||(filter==="pinned"?!!app.dock:recent.includes(app.id));
      return matches&&matchesFilter;
    });
  },[apps,filter,query,recent]);
  const launch=(id:string)=>{
    const result=window.WebOSAppRegistry?.launch(id);
    setRecent(current=>{const next=[id,...current.filter(value=>value!==id)].slice(0,20);try{localStorage.setItem(RECENT_KEY,JSON.stringify(next));}catch{}return next;});
    setLauncherOpen(false);
    return result;
  };
  return <div className="webos-react-desktop" id="webos-react-desktop" data-runtime-ready={runtimeReady}>
    <svg aria-hidden="true" width="0" height="0" style={{position:"absolute",overflow:"hidden"}}><filter id="webos-glass-refraction" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency="0.018 0.026" numOctaves="2" seed="8" result="glass-noise"/><feDisplacementMap in="SourceGraphic" in2="glass-noise" scale="7" xChannelSelector="R" yChannelSelector="G"/></filter></svg>

    <div id="Desktop">
      <WebOSLiquidBackground />
      <AdaptiveExperience/>{sidebarOpen&&<aside className="webos-navigation-sidebar" aria-label="SparkOS navigation"><div className="webos-sidebar-heading"><div><strong>Navigate</strong><small>SparkOS workspace</small></div><button type="button" aria-label="Close navigation" onClick={()=>setSidebarOpen(false)}>{iconFor("close",16)}</button></div><div className="webos-sidebar-section"><span>WORKSPACE</span>{[["files","Files"],["notes","Notes"],["calendar","Calendar"],["paint","Paint"],["chapple","Chapple"]].map(([id,label])=><button type="button" key={id} onClick={()=>{launch(id);setSidebarOpen(false);}}><span>{iconFor(id)}</span>{label}</button>)}</div><div className="webos-sidebar-section"><span>SYSTEM & TOOLS</span>{[["settings","Settings"],["monitor","System Monitor"],["taskmanager","Task Manager"],["storage","Storage Manager"],["network","Network Manager"],["unkernel","Unkernel Linux"],["wasm","WASM Lab"],["appcreator","App Creator"],["appmanager","App Manager"]].map(([id,label])=><button type="button" key={id} onClick={()=>{launch(id);setSidebarOpen(false);}}><span>{iconFor(id)}</span>{label}</button>)}</div><div className="webos-sidebar-section"><span>WHAT'S NEW</span><button type="button" onClick={()=>{launch("release-log");setSidebarOpen(false);}}><span>{iconFor("release-log")}</span>Release Log</button><button type="button" onClick={()=>{launch("migration-guide");setSidebarOpen(false);}}><span>{iconFor("migration-guide")}</span>Migration Guide</button><a href="/page/dev.api.html" target="_blank" rel="noreferrer"><span>{iconFor("developer")}</span>Developer API ↗</a><a href="/page/what_is.html" target="_blank" rel="noreferrer"><span>{iconFor("about")}</span>Platform overview ↗</a></div></aside>}}
      <section id="desktop-icons" aria-label="Desktop shortcuts">{shortcuts.map(([app,label])=><button key={app} className="DesktopShortcut" type="button" data-desktop-app={app} onClick={()=>launch(app)}><span className="DesktopShortcutIcon">{iconFor(app,23)}</span><span>{label}</span></button>)}</section>
      <header id="taskbar" role="banner"><div id="taskbar-left"><button id="open-launcher" aria-label="Open Application Launcher" aria-haspopup="true" aria-expanded={launcherOpen} title="Launcher Menu" onClick={()=>setLauncherOpen(value=>!value)}><Menu size={17}/></button><span className="system-brand-text">SparkOS</span><button id="sidebar-toggle" className="StatusButton webos-sidebar-toggle" type="button" aria-label="Open navigation sidebar" aria-expanded={sidebarOpen} title="Navigation" onClick={()=>setSidebarOpen(value=>!value)}><PanelLeft size={16}/></button><WorkspaceSwitcher/></div><nav id="taskbar-apps" role="navigation" aria-label="Active Workspace Windows"><WindowTaskbar /></nav><div id="taskbar-right"><button className="StatusButton" id="network-status" title="System Connection Status">Online</button><div className="relative"><button className="StatusButton" id="power-toggle" type="button" aria-label="Power and session menu" aria-haspopup="true" aria-expanded={powerOpen} title="Power and session" onClick={()=>setPowerOpen(v=>!v)}><Power size={16}/></button>{powerOpen&&<div className="absolute bottom-11 right-0 z-[10070] w-56 rounded-xl border border-white/15 bg-slate-950/95 p-2 text-slate-100 shadow-2xl backdrop-blur-xl"><div className="px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">Power & session</div><button className="w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-white/10" onClick={()=>{setPowerOpen(false);if(window.WebOSLock?.isConfigured?.())window.WebOSLock.lock?.();else window.dispatchEvent(new CustomEvent("webos:lock-unconfigured"));}}><LockKeyhole size={14}/> Lock session</button><button className="w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-white/10" onClick={()=>{setPowerOpen(false);setSleeping(true);}}><Moon size={14}/> Sleep</button><button className="w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-white/10" onClick={()=>{setPowerOpen(false);location.reload();}}><RotateCw size={14}/> Restart SparkOS</button><div className="my-1 border-t border-white/10"/><button className="w-full rounded-lg px-3 py-2 text-left text-xs text-rose-300 hover:bg-rose-400/10" onClick={async()=>{setPowerOpen(false);try{await (window.WebOSCloud as unknown as {signOut?:()=>Promise<void>})?.signOut?.();}finally{sessionStorage.removeItem("webos-session");location.reload();}}}><LogOut size={14}/> Sign out</button></div>}</div><NotificationCenter/><time className="StatusButton" id="clock" title="System Calendar Time"/></div></header>
      <main id="window-workspace" aria-label="Desktop Workspace Layer"/><WindowRuntime/>
      <WebOSLiquidDock id="dock" className="webos-live-dock" bottomOffset={14} apps={apps.filter(app=>app.dock).map(app=>({id:app.id,label:app.name||app.id,icon:app.icon||"app-window",onSelect:()=>{launch(app.id);}}))} />
    </div>
    <section id="Launcher" className={"LauncherFS "+(launcherOpen?"active":"hidden")} role="dialog" aria-modal={launcherOpen} aria-label="Application Launcher Grid" aria-hidden={!launcherOpen} onMouseDown={event=>{if(event.target===event.currentTarget)setLauncherOpen(false);}}>
      <div className="LauncherInner glass"><header className="LauncherHeader"><h1>Launcher</h1><kbd className="sys-shortcut-hint">Press Esc to exit</kbd></header><div className="search-wrapper"><input className="LauncherSearch" id="launcher-search" type="search" placeholder="Search applications..." autoComplete="off" aria-controls="launcher-grid" value={query} onChange={event=>setQuery(event.target.value)}/></div><nav className="LauncherFilters" aria-label="Filter applications">{[["all","All apps"],["pinned","Pinned"],["recent","Recent"]].map(([id,label])=><button key={id} type="button" className={"LauncherFilter "+(filter===id?"active":"")} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}</nav><p className="LauncherCount" aria-live="polite">{visibleApps.length} application{visibleApps.length===1?"":"s"}</p><div className="LauncherGrid" id="launcher-grid" role="list" aria-busy={!runtimeReady}>{visibleApps.map(app=><button key={app.id} className="AppIcon" type="button" data-app={app.id} data-search={[app.name,app.description,app.id].join(" ").toLowerCase()} aria-label={(app.name||app.id)+": "+(app.description||"Open application")} onClick={()=>launch(app.id)}><strong>{app.icon||"▣"}</strong><span>{app.name||app.id}</span><small>{app.description||""}</small></button>)}</div></div>
    </section>
    {sleeping&&<div className="fixed inset-0 z-[200000] flex flex-col items-center justify-center gap-4 bg-slate-950/95 text-white backdrop-blur-2xl"><div className="text-4xl font-black tracking-tight">SparkOS</div><p className="text-sm text-slate-400">Sleeping · Your session is paused</p><button className="rounded-xl bg-sky-400 px-5 py-3 text-sm font-bold text-slate-950" onClick={()=>setSleeping(false)}>Wake SparkOS</button></div>}
    {!runtimeReady&&<div className="webos-runtime-loading is-starting" role="status" aria-live="polite"><span className="webos-runtime-dot" aria-hidden="true"/><span>Starting SparkOS…</span></div>}
    {bootError&&<div className="webos-runtime-error" role="alert">{bootError}</div>}
  </div>;
}