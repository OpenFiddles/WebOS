import { useEffect, useMemo, useRef, useState } from "react";
import { Accessibility, CloudCog, Database, FlaskConical, Monitor, Palette, Plug, SlidersHorizontal, Settings2, Crown } from "lucide-react";
import "./SettingsApp.css";
import { AdvancedSettings } from "./AdvancedSettings";
import { SystemToolsSettings } from "./SystemToolsSettings";
import { ExperimentalSettingsPanel } from "./ExperimentalSettingsPanel";
import { PlusSettings } from "./PlusSettings";
import { GoogleDriveSettings } from "./GoogleDriveSettings";
import { CloudComputeSettings } from "./CloudComputeSettings";
import { blobToDataUrl, readWallpaper, removeWallpaper, saveWallpaper } from "./wallpaperStore";

type Tab = "appearance" | "desktop" | "accessibility" | "system" | "plan" | "advanced" | "management" | "integrations" | "cloud" | "experimental";
type Preferences = {
  theme: string; uiTheme: string; accent: string; wallpaper: string; customWallpaper: string;
  reducedMotion: boolean; ambient: string;
  desktopStyle: string; windowStyle: string; customWindowStyle: string; density: string; taskbarPosition: string;
  autoHideTaskbar: boolean; launcherLayout: string; dockVisible: boolean;
  interfaceMode: string; uiScale: number; highContrast: boolean; alwaysFullscreen: boolean;
  brandName: string; brandSubtitle: string; brandLogo: string; brandVersion: string;
  customCss: string;
};
const KEYS = {
  theme:"webos-theme",accent:"webos-accent",wallpaper:"webos-wallpaper",customWallpaper:"webos-custom-wallpaper",
  reducedMotion:"webos-reduced-motion",ambient:"webos-ambient-animation",
  desktopStyle:"webos-desktop-style",windowStyle:"webos-window-style",
  density:"webos-density",taskbarPosition:"webos-taskbar-position",autoHideTaskbar:"webos-taskbar-autohide",
  launcherLayout:"webos-launcher-mode",uiTheme:"webos-ui-theme",customWindowStyle:"webos-custom-window-style",dockVisible:"webos-dock-visible",interfaceMode:"webos.interface-mode.v1",
  uiScale:"webos-ui-scale",highContrast:"webos-high-contrast",alwaysFullscreen:"webos-always-fullscreen",
  brandName:"webos-brand-name",brandSubtitle:"webos-brand-subtitle",brandLogo:"webos-brand-logo",
  brandVersion:"webos-brand-version",customCss:"webos-custom-css"
} as const;
const defaults: Preferences = {
  theme:"ocean",uiTheme:"dark",accent:"#D58B69",wallpaper:"aurora",customWallpaper:"",reducedMotion:false,
  ambient:"aurora",desktopStyle:"webos",windowStyle:"auto",customWindowStyle:"custom",density:"comfortable",
  taskbarPosition:"bottom",autoHideTaskbar:false,launcherLayout:"hybrid",dockVisible:true,interfaceMode:"auto",
  uiScale:100,highContrast:false,alwaysFullscreen:false,brandName:"SparkOS",brandSubtitle:"A browser-based desktop environment",
  brandLogo:"🖥️",brandVersion:"1.0",customCss:""
};
function readPreferences(): Preferences {
  const read=(key:string,fallback:string)=>{try{return localStorage.getItem(key)??fallback}catch{return fallback}};
  const legacy=(()=>{try{return JSON.parse(localStorage.getItem("webos-desktop-preferences-v1")||"{}")}catch{return {}}})();
  return {
    ...defaults,
    theme:read(KEYS.theme,String(legacy.theme||defaults.theme)),
    uiTheme:read(KEYS.uiTheme,defaults.uiTheme),
    accent:read(KEYS.accent,defaults.accent),
    wallpaper:read(KEYS.wallpaper,defaults.wallpaper),
    customWallpaper:read(KEYS.customWallpaper,""),
    reducedMotion:read(KEYS.reducedMotion,"false")==="true",
    ambient:read(KEYS.ambient,defaults.ambient),
    desktopStyle:read(KEYS.desktopStyle,defaults.desktopStyle),
    windowStyle:read(KEYS.windowStyle,defaults.windowStyle),
    customWindowStyle:read(KEYS.customWindowStyle,defaults.customWindowStyle),
    density:read(KEYS.density,String(legacy.density||defaults.density)),
    taskbarPosition:read(KEYS.taskbarPosition,String(legacy.taskbarPosition||defaults.taskbarPosition)),
    autoHideTaskbar:read(KEYS.autoHideTaskbar,"false")==="true",
    launcherLayout:read(KEYS.launcherLayout,defaults.launcherLayout),
    dockVisible:read(KEYS.dockVisible,String(legacy.dockVisible??true))!=="false",
    interfaceMode:read(KEYS.interfaceMode,"auto"),
    uiScale:Number(read(KEYS.uiScale,"100"))||100,
    highContrast:read(KEYS.highContrast,"false")==="true",
    alwaysFullscreen:read(KEYS.alwaysFullscreen,"false")==="true",
    brandName:read(KEYS.brandName,defaults.brandName),
    brandSubtitle:read(KEYS.brandSubtitle,defaults.brandSubtitle),
    brandLogo:read(KEYS.brandLogo,defaults.brandLogo),
    brandVersion:read(KEYS.brandVersion,defaults.brandVersion),
    customCss:read(KEYS.customCss,"")
  };
}
function persist(p:Preferences) {
  const values:Record<string,string> = {
    [KEYS.theme]:p.theme,[KEYS.uiTheme]:p.uiTheme,[KEYS.accent]:p.accent,[KEYS.wallpaper]:p.wallpaper,[KEYS.customWallpaper]:p.customWallpaper,
    [KEYS.reducedMotion]:String(p.reducedMotion),[KEYS.ambient]:p.ambient,
    [KEYS.desktopStyle]:p.desktopStyle,[KEYS.windowStyle]:p.windowStyle,[KEYS.customWindowStyle]:p.customWindowStyle,
    [KEYS.density]:p.density,[KEYS.taskbarPosition]:p.taskbarPosition,[KEYS.autoHideTaskbar]:String(p.autoHideTaskbar),
    [KEYS.launcherLayout]:p.launcherLayout,[KEYS.dockVisible]:String(p.dockVisible),[KEYS.interfaceMode]:p.interfaceMode,
    [KEYS.uiScale]:String(p.uiScale),[KEYS.highContrast]:String(p.highContrast),[KEYS.alwaysFullscreen]:String(p.alwaysFullscreen),
    [KEYS.brandName]:p.brandName,[KEYS.brandSubtitle]:p.brandSubtitle,[KEYS.brandLogo]:p.brandLogo,[KEYS.brandVersion]:p.brandVersion,
    [KEYS.customCss]:p.customCss
  };
  try { Object.entries(values).forEach(([key,value])=>localStorage.setItem(key,value)); } catch (error) { console.warn("[WebOS Settings] Could not persist every preference",error); }
  try { localStorage.setItem("webos-desktop-preferences-v1",JSON.stringify({theme:p.theme,density:p.density,taskbarPosition:p.taskbarPosition,dockVisible:p.dockVisible})); } catch {}
}
function apply(p:Preferences) {
  const body=document.body,root=document.documentElement;
  body.dataset.theme=p.theme;body.dataset.wallpaper=p.customWallpaper?"custom":p.wallpaper;body.dataset.reducedMotion=String(p.reducedMotion);
  body.dataset.desktopStyle=p.desktopStyle;body.dataset.windowStyle=p.windowStyle;
  body.dataset.ambient=p.ambient;body.dataset.webosDensity=p.density;body.dataset.webosTaskbarPosition=p.taskbarPosition;body.dataset.taskbarPosition=p.taskbarPosition;body.dataset.taskbarAutohide=String(p.autoHideTaskbar);body.dataset.webosTheme=p.uiTheme;body.dataset.webosWindowStyle=p.customWindowStyle;body.dataset.webosLauncherMode=p.launcherLayout;body.dataset.webosMode=p.interfaceMode==="auto"?(window.matchMedia("(max-width: 680px)").matches?"mobile":"desktop"):p.interfaceMode;body.classList.toggle("webos-refresh-light",p.uiTheme==="light");
  body.classList.toggle("webos-hide-dock",!p.dockVisible);body.classList.toggle("webos-high-contrast",p.highContrast);
  root.style.setProperty("--accent",p.accent);body.style.setProperty("--accent",p.accent);
  root.style.setProperty("--webos-ui-scale",String(p.uiScale/100));
  const brand=document.querySelector<HTMLElement>(".system-brand-text");if(brand)brand.textContent=p.brandName||"SparkOS";
  document.title=(p.brandName||"SparkOS")+" — Browser Desktop";body.dataset.brandSubtitle=p.brandSubtitle;body.dataset.brandLogo=p.brandLogo;body.dataset.brandVersion=p.brandVersion;if(brand){brand.dataset.brandLogo=p.brandLogo;brand.dataset.brandVersion=p.brandVersion;brand.title=p.brandSubtitle;brand.setAttribute("aria-label",p.brandName+" — "+p.brandSubtitle+" — "+p.brandVersion);} 
  // WebOSLiquidBackground exclusively owns desktop wallpaper rendering.
  const meta=document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');if(meta)meta.content=p.accent;
  let style=document.getElementById("webos-react-custom-css") as HTMLStyleElement|null;
  if(p.customCss){if(!style){style=document.createElement("style");style.id="webos-react-custom-css";document.head.append(style);}style.textContent=p.customCss.replace(/@import[^;]+;?/gi,"");}
  else style?.remove();
  window.dispatchEvent(new CustomEvent("webos:settings-changed",{detail:p}));
}
function download(data:unknown,name:string) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);
}
export function SettingsApp() {
  const [prefs,setPrefs]=useState<Preferences>(readPreferences);
  const [tab,setTab]=useState<Tab>("appearance");
  const [status,setStatus]=useState("Your preferences are saved on this device.");
  const [wallpaperPreview,setWallpaperPreview]=useState("");
  const picker=useRef<HTMLInputElement>(null);
  const update=<K extends keyof Preferences>(key:K,value:Preferences[K])=>setPrefs(current=>({...current,[key]:value}));
  const mounted=useRef(false);
  useEffect(()=>{if(!mounted.current){mounted.current=true;persist(prefs);apply(prefs);return;}persist(prefs);apply(prefs);},[prefs]);
  useEffect(()=>{
    let cancelled=false,objectUrl="";
    const load=async()=>{
      if(prefs.customWallpaper.startsWith("data:image/")){setWallpaperPreview(prefs.customWallpaper);return;}
      if(prefs.customWallpaper!=="indexeddb:active"){setWallpaperPreview("");return;}
      try{const blob=await readWallpaper();if(!cancelled&&blob){objectUrl=URL.createObjectURL(blob);setWallpaperPreview(objectUrl);}else if(!cancelled)setWallpaperPreview("");}
      catch{if(!cancelled)setWallpaperPreview("");}
    };
    void load();return()=>{cancelled=true;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[prefs.customWallpaper]);
  useEffect(()=>{
    if(!prefs.customWallpaper.startsWith("data:image/"))return;
    let cancelled=false;
    const migrate=async()=>{try{const response=await fetch(prefs.customWallpaper);const blob=await response.blob();await saveWallpaper(blob);if(!cancelled)update("customWallpaper","indexeddb:active");}
      catch(error){if(!cancelled)setStatus("Could not migrate the existing wallpaper: "+(error instanceof Error?error.message:String(error)));}};
    void migrate();return()=>{cancelled=true;};
  },[prefs.customWallpaper]);
  useEffect(()=>{const syncMode=()=>{document.body.dataset.webosMode=prefs.interfaceMode==="auto"?(window.matchMedia("(max-width: 680px)").matches?"mobile":"desktop"):prefs.interfaceMode;};window.addEventListener("resize",syncMode);syncMode();return()=>window.removeEventListener("resize",syncMode);},[prefs.interfaceMode]);
  useEffect(()=>{if(!prefs.alwaysFullscreen)return;const request=()=>{if(!document.fullscreenElement)void document.documentElement.requestFullscreen?.().catch(()=>{});};document.addEventListener("pointerdown",request,true);document.addEventListener("keydown",request,true);return()=>{document.removeEventListener("pointerdown",request,true);document.removeEventListener("keydown",request,true);};},[prefs.alwaysFullscreen]);
  const accentPresets=useMemo(()=>[["Terracotta","#D58B69"],["Ocean","#53b5ff"],["Violet","#8b5cf6"],["Pink","#ec4899"],["Orange","#f97316"],["Amber","#f5b942"],["Green","#22c55e"],["Teal","#14b8a6"],["Cyan","#06b6d4"],["Red","#ef4444"],["Lime","#a3e635"],["Orchid","#e879f9"],["Silver","#e5e7eb"],["Slate","#64748b"],["White","#ffffff"]],[]);
  const field=(label:string,control:React.ReactNode,help?:string)=><label className="ws-field"><span>{label}</span>{control}{help&&<small>{help}</small>}</label>;
  const select=(label:string,value:string,options:string[],key:keyof Preferences)=><select aria-label={label} value={value} onChange={e=>update(key,e.target.value as never)}>{options.map(v=><option key={v} value={v}>{v==="webos"?"SparkOS":v.replace(/-/g," ").replace(/\b\w/g,c=>c.toUpperCase())}</option>)}</select>;
  const toggle=(label:string,key:keyof Preferences,value:boolean,help?:string)=><label className="ws-toggle"><span><strong>{label}</strong>{help&&<small>{help}</small>}</span><input type="checkbox" checked={value} onChange={e=>update(key,e.target.checked as never)}/></label>;
  const saveProfile=async()=>{
    try{const values=Object.fromEntries(Object.entries(KEYS).map(([,key])=>[key,localStorage.getItem(key)]).filter(([,value])=>value!==null));
      if(prefs.customWallpaper==="indexeddb:active"){const blob=await readWallpaper();if(blob)values[KEYS.customWallpaper]=await blobToDataUrl(blob);}
      download({format:"webos-appearance-profile",version:2,values},"sparkos-settings-profile.json");setStatus("Settings profile exported.");
    }catch(error){setStatus("Export failed: "+(error instanceof Error?error.message:String(error)));}
  };
  const importProfile=async(file:File)=>{
    try{const data=JSON.parse(await file.text());
      if(![1,2].includes(data.version)||!["webos-appearance-profile","webos-settings-profile"].includes(data.format)||!data.values||typeof data.values!=="object"||Array.isArray(data.values))throw new Error("This is not a supported SparkOS settings profile.");
      const allowed=new Set(Object.values(KEYS));
      for(const [key,value] of Object.entries(data.values as Record<string,unknown>)){
        if(!allowed.has(key as never)||typeof value!=="string")continue;
        if(key===KEYS.customWallpaper&&value.startsWith("data:image/")){
          const blob=await (await fetch(value)).blob();if(blob.size>20*1024*1024)throw new Error("The profile wallpaper is larger than 20 MB.");
          await saveWallpaper(blob);localStorage.setItem(KEYS.customWallpaper,"indexeddb:active");
        }else if(key===KEYS.customWallpaper){await removeWallpaper();localStorage.setItem(key,value);}
        else if(value.length<3_000_000)localStorage.setItem(key,value);
      }
      setPrefs(readPreferences());setStatus("Settings profile imported.");
    }catch(error){setStatus("Import failed: "+(error instanceof Error?error.message:String(error)));}
  };
  const reset=async()=>{try{await removeWallpaper();}catch{}Object.values(KEYS).forEach(key=>localStorage.removeItem(key));localStorage.removeItem("webos-liquid-glass");localStorage.removeItem("webos-desktop-preferences-v1");setPrefs(defaults);setStatus("Settings restored to SparkOS defaults.");};
  const wallpaperFile=async(file?:File)=>{
    if(!file)return;
    if(!["image/png","image/jpeg","image/webp","image/gif","image/avif"].includes(file.type)){setStatus("Choose a PNG, JPG, WebP, GIF, or AVIF image.");return;}
    if(file.size>20*1024*1024){setStatus("Choose an image smaller than 20 MB.");return;}
    setStatus("Saving wallpaper to this device…");
    try{await saveWallpaper(file);update("customWallpaper","indexeddb:active");setStatus("Custom wallpaper saved on this device.");}
    catch(error){setStatus("Wallpaper could not be saved: "+(error instanceof Error?error.message:String(error)));}
  };
  const removeCustomWallpaper=async()=>{try{await removeWallpaper();}catch{}update("customWallpaper","");setStatus("Custom wallpaper removed.");};
  return <div className="ws-app">
    <aside className="ws-sidebar"><div className="ws-heading"><span className="ws-mark"><Settings2 size={18}/></span><div><strong>Settings</strong><small>SparkOS preferences</small></div></div>
      {([
        ["appearance","Appearance",<Palette size={16}/>],
        ["desktop","Desktop",<Monitor size={16}/>],
        ["accessibility","Accessibility",<Accessibility size={16}/>],
        ["system","System",<Database size={16}/>],
        ["plan","Plus plan",<Crown size={16}/>],
        ["advanced","Advanced",<SlidersHorizontal size={16}/>],
        ["management","Management",<Settings2 size={16}/>],
        ["integrations","Connected services",<Plug size={16}/>],
        ["cloud","Cloud compute",<CloudCog size={16}/>],
        ["experimental","Experimental Labs",<FlaskConical size={16}/>]
      ] as [Tab,string,React.ReactNode][]).map(([id,label,icon])=><button key={id} className={tab===id?"active":""} onClick={()=>setTab(id)}><span>{icon}</span>{label}</button>)}
      <div className="ws-sidebar-foot">Changes save automatically</div>
    </aside>
    <main className="ws-content">
      {tab==="appearance"&&<section><h1>Appearance</h1><p className="ws-intro">Make SparkOS feel like your workspace.</p>
        {field("Color theme",select("Color theme",prefs.theme,["ocean","mint","sunset","midnight","lavender","dark","light","system"],"theme"))}
        <div className="ws-field"><span>Accent color</span><div className="ws-swatches">{accentPresets.map(([name,color])=><button key={color} title={name} aria-label={name} className={prefs.accent.toLowerCase()===color.toLowerCase()?"selected":""} style={{background:color}} onClick={()=>update("accent",color)}/>)}</div><input type="color" aria-label="Custom accent color" value={prefs.accent} onChange={e=>update("accent",e.target.value)}/></div>
        {field("Wallpaper",<select aria-label="Wallpaper preset" value={prefs.wallpaper} onChange={e=>{update("wallpaper",e.target.value);update("customWallpaper","");}}>{["aurora","midnight","ember","ocean","sakura","forest","graphite","sunset","desert","alpine","nebula","coral","monochrome","sunrise","prism","glass"].map(v=><option key={v} value={v}>{v.replace(/-/g," ").replace(/\\b\\w/g,c=>c.toUpperCase())}</option>)}</select>)}
        {field("Custom wallpaper",<><input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" onChange={e=>{void wallpaperFile(e.target.files?.[0]);e.currentTarget.value="";}}/><button type="button" className="ws-secondary" onClick={()=>void removeCustomWallpaper()}>Remove custom image</button>{wallpaperPreview&&<div className="ws-wallpaper-preview"><img src={wallpaperPreview} alt="Current desktop wallpaper preview"/><span>Custom image active</span></div>}</>,"PNG, JPG, WebP, AVIF, or animated GIF. Up to 20 MB; stored locally outside browser preference storage.")}
        {field("Desktop atmosphere",select("Desktop atmosphere",prefs.ambient,["none","aurora","stars","mesh","waves","rain","liquid","gradient-shift","orbital"],"ambient"))}
      </section>}
      {tab==="desktop"&&<section><h1>Desktop</h1><p className="ws-intro">Choose how your workspace is arranged.</p>
        {field("UI theme",select("UI theme",prefs.uiTheme,["dark","light","system"],"uiTheme"))}
        {field("Desktop environment",select("Desktop environment",prefs.desktopStyle,["webos","macos","windows","chromeos","linux","floating","classic","minimal","tablet"],"desktopStyle"))}
        {field("Window appearance",select("Window appearance",prefs.windowStyle,["auto","glass","flat","compact"],"windowStyle"))}
        {field("Window decoration",select("Window decoration",prefs.customWindowStyle,["custom","compact"],"customWindowStyle"))}
        {field("Desktop density",select("Desktop density",prefs.density,["compact","comfortable"],"density"))}
        {field("Taskbar position",select("Taskbar position",prefs.taskbarPosition,["top","bottom"],"taskbarPosition"))}
        {field("Launcher layout",select("Launcher layout",prefs.launcherLayout,["hybrid","grid"],"launcherLayout"))}
        {toggle("Show application dock","dockVisible",prefs.dockVisible)}
        {toggle("Auto-hide taskbar","autoHideTaskbar",prefs.autoHideTaskbar)}
        {field("Preferred interface",select("Preferred interface",prefs.interfaceMode,["auto","desktop","mobile"],"interfaceMode"),"Automatic follows the current viewport width; desktop and mobile can be selected manually.")}
      </section>}
      {tab==="accessibility"&&<section><h1>Accessibility</h1><p className="ws-intro">Adjust readability and interaction.</p>
        {field("Text scale",<><input type="range" min="80" max="140" step="5" value={prefs.uiScale} onChange={e=>update("uiScale",Number(e.target.value))}/><output>{prefs.uiScale}%</output></> )}
        {toggle("High contrast","highContrast",prefs.highContrast)}
        {toggle("Reduce motion","reducedMotion",prefs.reducedMotion,"Also respects the device's reduced-motion preference in CSS.")}
        {toggle("Always use fullscreen when available","alwaysFullscreen",prefs.alwaysFullscreen,"Browser fullscreen still requires a user gesture.")}
      </section>}
      {tab==="system"&&<section><h1>System</h1><p className="ws-intro">Installation identity and portable preferences.</p>
        {field("Operating system name",<input maxLength={32} value={prefs.brandName} onChange={e=>update("brandName",e.target.value)}/>)}
        {field("System subtitle",<input maxLength={64} value={prefs.brandSubtitle} onChange={e=>update("brandSubtitle",e.target.value)}/>)}
        {field("Brand icon / emoji",<input maxLength={8} value={prefs.brandLogo} onChange={e=>update("brandLogo",e.target.value)}/>)}
        {field("Display version label",<input maxLength={24} value={prefs.brandVersion} onChange={e=>update("brandVersion",e.target.value)}/>)}
        {field("Custom CSS",<textarea rows={8} spellCheck={false} value={prefs.customCss} onChange={e=>update("customCss",e.target.value)} placeholder="/* Your custom SparkOS styles */"/>,"Custom CSS is injected into this browser session. Avoid untrusted CSS.")}
        <div className="ws-actions"><button onClick={saveProfile}>Export settings</button><button className="ws-secondary" onClick={()=>picker.current?.click()}>Import settings</button><button className="ws-danger" onClick={reset}>Reset all settings</button><input ref={picker} hidden type="file" accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];if(f)void importProfile(f);e.currentTarget.value="";}}/></div>
      </section>}
      {tab==="plan"&&<section><h1>Plus plan</h1><p className="ws-intro">Your SparkOS plan, and what Plus unlocks on top of the free tier.</p><PlusSettings /></section>}
      {tab==="advanced"&&<section><h1>Advanced</h1><p className="ws-intro">Window design, notifications, privacy, and developer controls.</p><AdvancedSettings /></section>}
      {tab==="management"&&<section><h1>Management</h1><p className="ws-intro">Backups, apps, device capabilities, browser permissions, storage, and update controls.</p><SystemToolsSettings /></section>}
      {tab==="integrations"&&<section><h1>Connected services</h1><p className="ws-intro">Manage services connected to your SparkOS account.</p><GoogleDriveSettings /></section>}
      {tab==="cloud"&&<section><h1>Cloud Compute</h1><p className="ws-intro">Access, connections, and resource controls for hosted compute.</p><CloudComputeSettings /></section>}
      {tab==="experimental"&&<ExperimentalSettingsPanel />}
      <p className="ws-status" role="status" aria-live="polite">{status}</p>
    </main>
  </div>;
}
