import "./mobile-surface.css";
import { WindowRuntime } from "./WindowRuntime";
import {useCallback,useEffect,useMemo,useState} from "react";
import {ArrowLeft,ArrowUpRight,Home,Search,Settings2,SquareStack,Wifi,WifiOff,X} from "lucide-react";
import { AdaptiveExperience } from "./AdaptiveExperience";
import { AppGlyph } from "./AppGlyph";
type App={id:string;name?:string;description?:string;icon?:string;dock?:boolean};
type RunningWindow={id:string;title:string;minimized:boolean;active:boolean};
type DeviceSnapshot={online:boolean;battery:string;storage:string;display:string;install:string};
const FALLBACK_APPS:App[]=[];
const IMPLEMENTED_APP_IDS=new Set(["files","notes","settings","calendar","chapple","calculator","about","monitor","taskmanager","appcreator","unkernel","paint","wasm","appmanager"]);
function getWindows():RunningWindow[]{
 return [...document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell")].filter(w=>!w.classList.contains("is-closing")).map(w=>({id:w.dataset.webosAppId||w.id,title:w.querySelector(".window-title-text")?.textContent||"Application",minimized:w.classList.contains("is-minimized"),active:w.classList.contains("is-mobile-active")}));
}
function formatBytes(value:number){if(!Number.isFinite(value))return "Unavailable";const units=["B","KB","MB","GB","TB"];let n=value,i=0;while(n>=1024&&i<units.length-1){n/=1024;i++;}return n.toFixed(i>1?1:0)+" "+units[i];}
export function MobileSurface({runtimeReady,bootError}:{runtimeReady:boolean;bootError:string}){
 const[apps,setApps]=useState<App[]>(FALLBACK_APPS),[query,setQuery]=useState(""),[drawerOpen,setDrawerOpen]=useState(false),[quickOpen,setQuickOpen]=useState(false),[windows,setWindows]=useState<RunningWindow[]>([]),[snapshot,setSnapshot]=useState<DeviceSnapshot>({online:navigator.onLine,battery:"Checking…",storage:"Checking…",display:"Checking…",install:"Browser mode"}),[clock,setClock]=useState(()=>new Date());
 const refreshApps=useCallback(()=>setApps((window.WebOSAppRegistry?.all?.()||[]).filter(app=>IMPLEMENTED_APP_IDS.has(app.id))),[]);
 const refreshWindows=useCallback(()=>setWindows(getWindows()),[]);
 const refreshDevice=useCallback(async()=>{
  const online=navigator.onLine;
  let battery="Not exposed by this browser";
  const batteryApi=(navigator as Navigator&{getBattery?:()=>Promise<{level:number;charging:boolean}>}).getBattery;
  if(batteryApi){try{const b=await batteryApi.call(navigator);battery=Math.round(b.level*100)+"%"+(b.charging?" · Charging":"");}catch{battery="Unavailable";}}
  let storage="Unavailable";
  try{const estimate=await navigator.storage?.estimate?.();if(estimate?.usage!=null)storage=formatBytes(estimate.usage)+" used"+(estimate.quota!=null?" / "+formatBytes(estimate.quota)+" quota":"");}catch{}
  const width=window.visualViewport?.width||window.innerWidth,height=window.visualViewport?.height||window.innerHeight;
  const standalone=window.matchMedia("(display-mode: standalone)").matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
  setSnapshot({online,battery,storage,display:Math.round(width)+" × "+Math.round(height)+" · "+(width>=height?"Landscape":"Portrait"),install:standalone?"Installed app":"Browser mode"});
 },[]);
 useEffect(()=>{refreshApps();refreshWindows();void refreshDevice();const onApps=()=>refreshApps(),onWindows=()=>refreshWindows(),onOnline=()=>setSnapshot(s=>({...s,online:true})),onOffline=()=>setSnapshot(s=>({...s,online:false}));window.addEventListener("webos:apps-changed",onApps);window.addEventListener("webos:windows-changed",onWindows);window.addEventListener("online",onOnline);window.addEventListener("offline",onOffline);const observer=new MutationObserver(refreshWindows);const workspace=document.getElementById("window-workspace");if(workspace)observer.observe(workspace,{childList:true,subtree:true,attributes:true,attributeFilter:["class"]});const clockId=window.setInterval(()=>setClock(new Date()),30000);return()=>{window.removeEventListener("webos:apps-changed",onApps);window.removeEventListener("webos:windows-changed",onWindows);window.removeEventListener("online",onOnline);window.removeEventListener("offline",onOffline);observer.disconnect();window.clearInterval(clockId);};},[refreshApps,refreshWindows,refreshDevice]);
 useEffect(()=>{const workspace=document.getElementById("window-workspace");if(!workspace)return;const onClick=(event:MouseEvent)=>{const target=event.target as HTMLElement|null;const win=target?.closest<HTMLElement>(".window-shell");if(target?.closest(".mobile-home")&&win){event.preventDefault();win.querySelector<HTMLButtonElement>(".win-btn.minimize")?.click();}if(target?.closest(".mobile-switcher")){event.preventDefault();setQuickOpen(true);refreshWindows();void refreshDevice();}};workspace.addEventListener("click",onClick);return()=>workspace.removeEventListener("click",onClick);},[refreshWindows,refreshDevice]);
 const launch=(id:string)=>{const result=window.WebOSAppRegistry?.launch(id);setDrawerOpen(false);setQuickOpen(false);if(!result){refreshWindows();return;}window.setTimeout(refreshWindows,80);};
 const back=()=>{
  if(drawerOpen){setDrawerOpen(false);return;}
  if(quickOpen){setQuickOpen(false);return;}
  const activeWindows=[...document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell.is-mobile-active")];
  const active=activeWindows[activeWindows.length-1];
  if(active){const escape=new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true});document.dispatchEvent(escape);if(!escape.defaultPrevented)active.querySelector<HTMLButtonElement>(".win-btn.minimize")?.click();refreshWindows();}
 };
 const goHome=()=>{
  setDrawerOpen(false);setQuickOpen(false);
  document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell:not(.is-minimized):not(.is-closing)").forEach(win=>win.querySelector<HTMLButtonElement>(".win-btn.minimize")?.click());
  document.body.removeAttribute("data-app-open");
  refreshWindows();
 };
 const showRecent=()=>{setDrawerOpen(false);setQuickOpen(true);refreshWindows();void refreshDevice();};
 const focus=(id:string)=>{const win=[...document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell")].find(w=>(w.dataset.webosAppId||w.id)===id);if(win){win.classList.remove("is-minimized");win.inert=false;win.removeAttribute("aria-hidden");window.focusWindow?.(win);}setQuickOpen(false);refreshWindows();};
 const close=(id:string)=>{const win=[...document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell")].find(w=>(w.dataset.webosAppId||w.id)===id);win?.querySelector<HTMLButtonElement>(".win-btn.close")?.click();};
 const closeAll=()=>{[...document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell")].forEach(w=>w.querySelector<HTMLButtonElement>(".win-btn.close")?.click());setQuickOpen(false);};
 const visible=useMemo(()=>apps.filter(a=>[a.name,a.description,a.id].some(v=>String(v||"").toLowerCase().includes(query.trim().toLowerCase()))),[apps,query]);
 const favourites=apps.filter(a=>a.dock);
 const dock=(favourites.length?favourites:apps).slice(0,4);
 const dateLabel=new Intl.DateTimeFormat(undefined,{weekday:"short",month:"short",day:"numeric"}).format(clock);
 return <div className="webos-mobile" id="webos-mobile"><AdaptiveExperience/>
  <header className="mobile-status"><span>{clock.toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}</span><div><span className={snapshot.online?"mobile-online":"mobile-offline"}>{snapshot.online?<Wifi size={13}/>:<WifiOff size={13}/>} {snapshot.online?"Online":"Offline"}</span><button type="button" onClick={()=>{setQuickOpen(true);void refreshDevice();}} aria-label="Open quick settings"><Settings2 size={17}/></button></div></header>
  <main className="mobile-home-content">
   <section className="mobile-greeting"><div><span className="mobile-eyebrow">OPENFIDDLES · SPARKOS</span><h1>{clock.getHours()<12?"Good morning.":clock.getHours()<18?"Good afternoon.":"Good evening."}</h1></div><span className="mobile-date">{dateLabel}</span></section>
   <label className="mobile-search"><Search size={16}/><input type="search" placeholder="Search apps" value={query} onFocus={()=>setDrawerOpen(true)} onChange={e=>{setQuery(e.target.value);setDrawerOpen(true);}} aria-label="Search applications"/></label>
   <section><div className="mobile-section-head"><strong>Favourites</strong><button type="button" onClick={()=>setDrawerOpen(true)}>All apps <ArrowUpRight size={13}/></button></div><div className="mobile-app-grid">{favourites.slice(0,8).map((app,i)=><button className="mobile-app-tile" type="button" key={app.id} onClick={()=>launch(app.id)} style={{"--tile-index":i} as React.CSSProperties}><span className="mobile-app-icon"><AppGlyph id={app.id} size={26}/></span><span>{app.name||app.id}</span></button>)}{!favourites.length&&<p className="mobile-empty">No favourites are pinned yet. Open All apps to launch an application.</p>}</div></section>
  </main>
  <footer className="mobile-dock-wrap"><nav className="mobile-dock" aria-label="Quick launch">{dock.map(app=><button className="mobile-dock-app" type="button" key={app.id} onClick={()=>launch(app.id)} aria-label={"Open "+(app.name||app.id)} title={app.name}><AppGlyph id={app.id} size={24}/></button>)}</nav><div className="mobile-home-indicator"/></footer>
  <nav className="mobile-system-navigation" aria-label="System navigation">
   <button type="button" aria-label="Back" title="Back" onClick={back}><ArrowLeft size={21}/></button>
   <button type="button" aria-label="Home" title="Home" onClick={goHome}><Home size={21}/></button>
   <button type="button" aria-label="Recent apps" title="Recent apps" onClick={showRecent}><SquareStack size={21}/></button>
  </nav>
  <section className={"mobile-overlay "+(drawerOpen?"open":"")} aria-hidden={!drawerOpen} inert={!drawerOpen}><header><h2>All apps</h2><button type="button" onClick={()=>setDrawerOpen(false)} aria-label="Close app drawer"><X size={17}/></button></header><input className="mobile-drawer-search" type="search" placeholder="Find an app" value={query} onChange={e=>setQuery(e.target.value)}/><div className="mobile-drawer-grid">{visible.map(app=><button type="button" key={app.id} onClick={()=>launch(app.id)}><span><AppGlyph id={app.id} size={22}/></span><strong>{app.name||app.id}</strong><small>{app.description||app.id}</small></button>)}{!visible.length&&<p className="mobile-empty">No matching applications.</p>}</div></section>
  <section className={"mobile-overlay mobile-control-center "+(quickOpen?"open":"")} aria-hidden={!quickOpen} inert={!quickOpen}><header><h2>Quick settings</h2><button type="button" onClick={()=>setQuickOpen(false)} aria-label="Close quick settings"><X size={17}/></button></header><div className="mobile-device-grid"><article><small>Connection</small><strong>{snapshot.online?"Online":"Offline"}</strong></article><article><small>Battery</small><strong>{snapshot.battery}</strong></article><article><small>Site storage</small><strong>{snapshot.storage}</strong></article><article><small>Display</small><strong>{snapshot.display}</strong></article><article><small>Install state</small><strong>{snapshot.install}</strong></article></div><div className="mobile-running-head"><strong>Running apps</strong><span>{windows.length} open</span><button type="button" onClick={()=>void refreshWindows()}>Refresh</button>{windows.length>0&&<button type="button" onClick={closeAll}>Close all</button>}</div><div className="mobile-running-list">{windows.map(win=><div className="mobile-running-row" key={win.id}><button type="button" onClick={()=>focus(win.id)} aria-current={win.active}><strong>{win.title}</strong><small>{win.minimized?"Minimized":win.active?"Active":"Running"}</small></button><button type="button" className="mobile-running-close" onClick={()=>close(win.id)} aria-label={"Close "+win.title}>×</button></div>)}{!windows.length&&<p className="mobile-empty">No apps are running.</p>}</div><button type="button" className="mobile-refresh" onClick={()=>void refreshDevice()}>Refresh device status</button></section>
  {bootError&&<div className="mobile-error" role="alert">{bootError}</div>}
  {!runtimeReady&&<div className="mobile-runtime-status" role="status">Starting SparkOS services…</div>}
  <WindowRuntime/>
 </div>;
}
