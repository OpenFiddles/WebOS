import {useCallback,useEffect,useMemo,useState} from "react";
import { WindowTaskbar } from "./WindowTaskbar";
import { WindowRuntime } from "./WindowRuntime";
type AppDefinition={id:string;name?:string;description?:string;icon?:string;dock?:boolean};
type DesktopSurfaceProps={runtimeReady:boolean;bootError:string};
declare global { interface Window { closeLauncher?: () => void; openLauncher?: () => void } }
const shortcuts:[string,string,string][]=[["files","📁","Files"],["paint","🎨","Paint"],["calendar","📅","Calendar"],["notes","📝","Notes"],["alpine","🖥️","FlairOS"],["appcreator","🧩","App Creator"]];
const RECENT_KEY="webos-launcher-recent-v1";
export function DesktopSurface({runtimeReady,bootError}:DesktopSurfaceProps){
  const[apps,setApps]=useState<AppDefinition[]>([]);
  const[launcherOpen,setLauncherOpen]=useState(false);
  const[query,setQuery]=useState("");
  const[filter,setFilter]=useState("all");
  const[recent,setRecent]=useState<string[]>([]);
  const closeLauncher=useCallback(()=>setLauncherOpen(false),[]);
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
    <template id="WindowTemplate"><div className="window-shell glass" role="dialog" aria-modal="false"><div className="resize-handle top" data-direction="n"/><div className="resize-handle right" data-direction="e"/><div className="resize-handle bottom" data-direction="s"/><div className="resize-handle left" data-direction="w"/><div className="resize-handle corner-se" data-direction="se"/><header className="window-titlebar"><div className="window-title-content"><img className="window-icon" src="" alt="" aria-hidden="true"/><span className="window-title-text">Application</span></div><nav className="window-controls" aria-label="Window Management Actions"><button className="win-btn minimize" aria-label="Minimize Window" title="Minimize">−</button><button className="win-btn maximize" aria-label="Maximize Window" title="Maximize">□</button><button className="win-btn close" aria-label="Close Window" title="Close">×</button></nav></header><main className="window-body"/></div></template>
    <div id="Desktop">
      <section id="desktop-icons" aria-label="Desktop shortcuts">{shortcuts.map(([app,icon,label])=><button key={app} className="DesktopShortcut" type="button" data-desktop-app={app} onClick={()=>launch(app)}><span className="DesktopShortcutIcon">{icon}</span><span>{label}</span></button>)}</section>
      <header id="taskbar" role="banner"><div id="taskbar-left"><button id="open-launcher" aria-label="Open Application Launcher" aria-haspopup="true" aria-expanded={launcherOpen} title="Launcher Menu" onClick={()=>setLauncherOpen(value=>!value)}>☰</button><span className="system-brand-text">WebOS</span></div><nav id="taskbar-apps" role="navigation" aria-label="Active Workspace Windows"><WindowTaskbar /></nav><div id="taskbar-right"><button className="StatusButton" id="network-status" title="System Connection Status">Online</button><button className="StatusButton" id="power-toggle" type="button" aria-label="Power and session menu" aria-haspopup="true" aria-expanded="false" title="Power and session">⏻</button><button className="StatusButton" id="notification-toggle" type="button" aria-label="Notifications" aria-expanded="false" title="Notifications">♢ <span id="notification-count" hidden>0</span></button><time className="StatusButton" id="clock" title="System Calendar Time"/></div></header>
      <main id="window-workspace" aria-label="Desktop Workspace Layer"/><WindowRuntime/>
      <nav id="dock" className="dock-glass" aria-label="Pinned Fast-Launch Applications">{apps.filter(app=>app.dock).map(app=><button key={app.id} className="DockIcon" type="button" title={app.name||app.id} aria-label={"Open "+(app.name||app.id)} onClick={()=>launch(app.id)}>{app.icon||"▣"}</button>)}</nav>
    </div>
    <section id="Launcher" className={"LauncherFS "+(launcherOpen?"active":"hidden")} role="dialog" aria-modal={launcherOpen} aria-label="Application Launcher Grid" aria-hidden={!launcherOpen} onMouseDown={event=>{if(event.target===event.currentTarget)setLauncherOpen(false);}}>
      <div className="LauncherInner glass"><header className="LauncherHeader"><h1>Launcher</h1><kbd className="sys-shortcut-hint">Press Esc to exit</kbd></header><div className="search-wrapper"><input className="LauncherSearch" id="launcher-search" type="search" placeholder="Search applications..." autoComplete="off" aria-controls="launcher-grid" value={query} onChange={event=>setQuery(event.target.value)}/></div><nav className="LauncherFilters" aria-label="Filter applications">{[["all","All apps"],["pinned","Pinned"],["recent","Recent"]].map(([id,label])=><button key={id} type="button" className={"LauncherFilter "+(filter===id?"active":"")} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}</nav><p className="LauncherCount" aria-live="polite">{visibleApps.length} application{visibleApps.length===1?"":"s"}</p><div className="LauncherGrid" id="launcher-grid" role="list" aria-busy={!runtimeReady}>{visibleApps.map(app=><button key={app.id} className="AppIcon" type="button" data-app={app.id} data-search={[app.name,app.description,app.id].join(" ").toLowerCase()} aria-label={(app.name||app.id)+": "+(app.description||"Open application")} onClick={()=>launch(app.id)}><strong>{app.icon||"▣"}</strong><span>{app.name||app.id}</span><small>{app.description||""}</small></button>)}</div></div>
    </section>
    {!runtimeReady&&<div className="webos-runtime-loading is-starting" role="status" aria-live="polite"><span className="webos-runtime-dot" aria-hidden="true"/><span>Starting WebOS…</span></div>}
    {bootError&&<div className="webos-runtime-error" role="alert">{bootError}</div>}
  </div>;
}