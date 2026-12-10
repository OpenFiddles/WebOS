import {useEffect,useState} from "react";
import "./AdvancedSettings.css";
import { LockSecuritySettings } from "./LockSecuritySettings";
import { VisualCSSInspector } from "./VisualCSSInspector";
type Advanced={radius:number;blur:number;opacity:number;shadow:number;titleHeight:number;border:string;titleColor:string;notifyErrors:boolean;notifyUpdates:boolean;debug:boolean;accessibility:string;motion:string};
const KEY="webos-settings-advanced-v1";
const defaults:Advanced={radius:14,blur:18,opacity:92,shadow:45,titleHeight:42,border:"#ffffff",titleColor:"#ffffff",notifyErrors:true,notifyUpdates:true,debug:false,accessibility:"default",motion:"cinematic"};
function read():Advanced{
 try {
  const saved=JSON.parse(localStorage.getItem(KEY)||"{}");
  const legacy=JSON.parse(localStorage.getItem("webos-window-designer-state")||"{}");
  return {...defaults,radius:legacy.radius??defaults.radius,blur:legacy.blur??defaults.blur,opacity:legacy.opacity??defaults.opacity,shadow:legacy.shadow??defaults.shadow,titleHeight:legacy["title-height"]??defaults.titleHeight,border:legacy.border??defaults.border,titleColor:legacy["title-text"]??defaults.titleColor,...saved};
 } catch { return {...defaults}; }
}
export function AdvancedSettings(){
 const [value,setValue]=useState<Advanced>(read);const [status,setStatus]=useState("Advanced preferences are stored on this device.");
 const update=<K extends keyof Advanced>(key:K,next:Advanced[K])=>setValue(v=>({...v,[key]:next}));
 useEffect(()=>{try{
  localStorage.setItem(KEY,JSON.stringify(value));
  localStorage.setItem("webos-notify-errors",String(value.notifyErrors));
  localStorage.setItem("webos-notify-updates",String(value.notifyUpdates));
  localStorage.setItem("webos-debug-mode",String(value.debug));
  localStorage.setItem("webos-motion-style",value.motion);
  localStorage.setItem("webos-window-designer-state",JSON.stringify({radius:value.radius,blur:value.blur,opacity:value.opacity,shadow:value.shadow,"title-height":value.titleHeight,border:value.border,"title-text":value.titleColor}));
 }catch{setStatus("Could not save all advanced preferences.");}
 const root=document.documentElement;root.style.setProperty("--webos-window-radius",value.radius+"px");root.style.setProperty("--webos-window-blur",value.blur+"px");root.style.setProperty("--webos-window-opacity",String(value.opacity/100));root.style.setProperty("--webos-window-shadow-strength",String(value.shadow/100));root.style.setProperty("--webos-titlebar-height",value.titleHeight+"px");root.style.setProperty("--webos-window-border",value.border);root.style.setProperty("--webos-titlebar-color",value.titleColor);
 document.body.dataset.webosDebug=String(value.debug);document.body.dataset.webosMotion=value.motion;document.body.dataset.webosAccessibility=value.accessibility;
 document.body.classList.toggle("webos-large-targets",value.accessibility==="large-targets");
 document.body.classList.toggle("webos-high-readability",value.accessibility==="high-readability");
 window.dispatchEvent(new CustomEvent("webos:settings-advanced-changed",{detail:value}));
 },[value]);
 const slider=(label:string,k:keyof Advanced,min:number,max:number,suffix="")=><label className="wsa-range"><span>{label}<output>{value[k]}{suffix}</output></span><input type="range" min={min} max={max} value={value[k] as number} onChange={e=>update(k,Number(e.target.value) as never)}/></label>;
 const toggle=(label:string,k:keyof Advanced,help:string)=><label className="wsa-toggle"><span><strong>{label}</strong><small>{help}</small></span><input type="checkbox" checked={value[k] as boolean} onChange={e=>update(k,e.target.checked as never)}/></label>;
 const downloadCss=()=>{const css=":root { --webos-window-radius:"+value.radius+"px; --webos-window-blur:"+value.blur+"px; --webos-window-opacity:"+(value.opacity/100)+"; --webos-window-shadow-strength:"+(value.shadow/100)+"; --webos-titlebar-height:"+value.titleHeight+"px; --webos-window-border:"+value.border+"; --webos-titlebar-color:"+value.titleColor+"; }";const a=document.createElement("a"),url=URL.createObjectURL(new Blob([css],{type:"text/css"}));a.href=url;a.download="webos-window-theme.css";a.click();URL.revokeObjectURL(url);};
 return <div className="wsa-root"><section className="wsa-card"><h2>Window designer</h2><p>Fine-tune the native window surfaces. Changes apply immediately in this browser.</p>{slider("Corner radius","radius",0,28,"px")}{slider("Background blur","blur",0,32,"px")}{slider("Panel opacity","opacity",55,100,"%")}{slider("Shadow strength","shadow",0,100,"%")}{slider("Title bar height","titleHeight",32,64,"px")}<div className="wsa-colors"><label>Window border<input type="color" value={value.border} onChange={e=>update("border",e.target.value)}/></label><label>Title bar text<input type="color" value={value.titleColor} onChange={e=>update("titleColor",e.target.value)}/></label></div><button onClick={downloadCss}>Export window theme CSS</button><button className="wsa-secondary" onClick={()=>setValue(defaults)}>Reset window design</button></section>
 <section className="wsa-card wsa-motion-card"><h2>Motion & animations</h2><p>Choose how SparkOS moves. Cinematic and expressive modes add richer transitions to windows, the launcher, dock, and desktop controls.</p><label className="wsa-select">Motion profile<select value={value.motion} onChange={e=>update("motion",e.target.value)}><option value="cinematic">Cinematic · dramatic and fluid</option><option value="expressive">Expressive · lively and springy</option><option value="subtle">Subtle · quick and restrained</option><option value="off">Off · disable SparkOS animations</option></select></label><div className="wsa-motion-preview"><span className="wsa-motion-orbit"></span><span className="wsa-motion-orbit wsa-motion-orbit-two"></span><strong>SPARKOS MOTION</strong><small>Live motion profile</small></div><small>System reduced-motion preferences are always respected.</small></section>
 <VisualCSSInspector />
 <LockSecuritySettings />
 <section className="wsa-card"><h2>Notifications</h2><p>Choose which SparkOS notices may be generated. Browser notification permission remains controlled by the browser.</p>{toggle("Application error notices","notifyErrors","Show app-level error notifications.")}{toggle("Update notices","notifyUpdates","Show update availability notices when supported.")}<small>Permission: {"Notification"in window?Notification.permission:"Not supported"}</small></section>
 <section className="wsa-card"><h2>Privacy & security</h2><p>SparkOS runs inside your browser sandbox. Review site permissions and browser controls here.</p><div className="wsa-info"><strong>Site storage</strong><span>Notes, calendar events, files, and preferences are stored in this browser profile unless a connected service explicitly syncs them.</span></div><div className="wsa-info"><strong>Device permissions</strong><span>Camera, microphone, location, USB, and other device access require browser permission and user action.</span></div><button onClick={()=>{const url=location.origin;try{window.open(url,"_blank","noopener");setStatus("Opened this SparkOS origin in a new tab; manage site permissions from browser controls.");}catch{setStatus("Use your browser's site settings to review permissions.");}}}>Open site permission controls</button></section>
 <section className="wsa-card"><h2>Developer settings</h2><p>Diagnostic preferences for this SparkOS installation.</p>{toggle("Debug mode","debug","Expose the debug preference to SparkOS apps; this does not grant extra browser privileges.")}<label className="wsa-select">Accessibility preset<select value={value.accessibility} onChange={e=>update("accessibility",e.target.value)}><option value="default">Default</option><option value="large-targets">Larger controls</option><option value="high-readability">High readability</option></select></label><div className="wsa-info"><strong>Frontend</strong><span>React + TypeScript · Vite build</span></div><div className="wsa-info"><strong>Runtime</strong><span>Browser sandbox · IndexedDB filesystem</span></div><button className="wsa-secondary" onClick={()=>{setValue(defaults);setStatus("Advanced preferences reset.");}}>Restore advanced defaults</button></section>
 <p className="wsa-status" role="status">{status}</p></div>;
}