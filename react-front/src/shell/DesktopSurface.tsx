import type {ReactNode} from "react";

type DesktopSurfaceProps={runtimeReady:boolean;bootError:string};
const shortcuts:[string,string,string][]=[
  ["files","📁","Files"],
  ["paint","🎨","Paint"],
  ["calendar","📅","Calendar"],
  ["notes","📝","Notes"],
  ["alpine","🖥️","FlairOS"],
  ["appcreator","🧩","App Creator"]
];
export function DesktopSurface({runtimeReady,bootError}:DesktopSurfaceProps){
  return <div className="webos-react-desktop" id="webos-react-desktop" data-runtime-ready={runtimeReady}>
    <svg aria-hidden="true" width="0" height="0" style={{position:"absolute",overflow:"hidden"}}><filter id="webos-glass-refraction" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency="0.018 0.026" numOctaves="2" seed="8" result="glass-noise"/><feDisplacementMap in="SourceGraphic" in2="glass-noise" scale="7" xChannelSelector="R" yChannelSelector="G"/></filter></svg>
    <template id="WindowTemplate"><div className="window-shell glass" role="dialog" aria-modal="false"><div className="resize-handle top" data-direction="n"/><div className="resize-handle right" data-direction="e"/><div className="resize-handle bottom" data-direction="s"/><div className="resize-handle left" data-direction="w"/><div className="resize-handle corner-se" data-direction="se"/><header className="window-titlebar"><div className="window-title-content"><img className="window-icon" src="" alt="" aria-hidden="true"/><span className="window-title-text">Application</span></div><nav className="window-controls" aria-label="Window Management Actions"><button className="win-btn minimize" aria-label="Minimize Window" title="Minimize">−</button><button className="win-btn maximize" aria-label="Maximize Window" title="Maximize">□</button><button className="win-btn close" aria-label="Close Window" title="Close">×</button></nav></header><main className="window-body"/></div></template>
    <div id="Desktop">
      <section id="desktop-icons" aria-label="Desktop shortcuts">{shortcuts.map(([app,icon,label])=><button key={app} className="DesktopShortcut" type="button" data-desktop-app={app}><span className="DesktopShortcutIcon">{icon}</span><span>{label}</span></button>)}</section>
      <header id="taskbar" role="banner"><div id="taskbar-left"><button id="open-launcher" aria-label="Open Application Launcher" aria-haspopup="true" aria-expanded="false" title="Launcher Menu">☰</button><span className="system-brand-text">WebOS</span></div><nav id="taskbar-apps" role="navigation" aria-label="Active Workspace Windows"/><div id="taskbar-right"><button className="StatusButton" id="network-status" title="System Connection Status">Online</button><button className="StatusButton" id="power-toggle" type="button" aria-label="Power and session menu" aria-haspopup="true" aria-expanded="false" title="Power and session">⏻</button><button className="StatusButton" id="notification-toggle" type="button" aria-label="Notifications" aria-expanded="false" title="Notifications">♢ <span id="notification-count" hidden>0</span></button><time className="StatusButton" id="clock" title="System Calendar Time"/></div></header>
      <main id="window-workspace" aria-label="Desktop Workspace Layer"/>
      <nav id="dock" className="dock-glass" aria-label="Pinned Fast-Launch Applications"/>
    </div>
    <section id="Launcher" className="LauncherFS hidden" role="dialog" aria-modal="true" aria-label="Application Launcher Grid"><div className="LauncherInner glass"><header className="LauncherHeader"><h1>Launcher</h1><kbd className="sys-shortcut-hint">Press Esc to exit</kbd></header><div className="search-wrapper"><input className="LauncherSearch" id="launcher-search" type="search" placeholder="Search applications..." autoComplete="off" aria-controls="launcher-grid"/></div><div className="LauncherGrid" id="launcher-grid" role="feed" aria-busy="false"/></div></section>
    {!runtimeReady&&<div className="webos-runtime-loading" role="status">Starting WebOS desktop services…</div>}
    {bootError&&<div className="webos-runtime-error" role="alert">{bootError}</div>}
  </div>;
}
