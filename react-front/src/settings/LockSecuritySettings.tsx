import {useEffect,useState} from "react";
import "./LockSecuritySettings.css";
type LockApi={configure:(mode:string,secret:string)=>Promise<boolean>;lock:()=>boolean;isConfigured:()=>boolean;getMode:()=>string|null;remove:()=>void};
const KEY="webos-lock-config";
export function LockSecuritySettings(){
 const [mode,setMode]=useState("pin"),[pin,setPin]=useState(""),[pattern,setPattern]=useState<number[]>([]),[startup,setStartup]=useState(false),[configured,setConfigured]=useState(false),[status,setStatus]=useState("This is a local session convenience lock, not device authentication.");
 const api=()=> (window as unknown as {WebOSLock?:LockApi}).WebOSLock;
 useEffect(()=>{setMode(api()?.getMode()||"pin");setConfigured(api()?.isConfigured()||false);setStartup(localStorage.getItem("webos-lock-on-startup")==="true");},[]);
 const toggleStartup=(v:boolean)=>{setStartup(v);localStorage.setItem("webos-lock-on-startup",String(v));};
 const save=async()=>{try{const service=api();if(!service)throw Error("The session-lock service is unavailable. Reload WebOS and try again.");const secret=mode==="pin"?pin:mode==="pattern"?pattern.join("-"):"";if(mode==="pin"&&pin.trim().length<4)throw Error("PIN must contain at least four characters.");if(mode==="pattern"&&pattern.length<4)throw Error("Select at least four different pattern dots.");if(!await service.configure(mode,secret))throw Error("The session-lock service did not save the configuration.");setPin("");setPattern([]);setConfigured(true);setStatus(mode==="swipe"?"Swipe convenience lock saved.":"Lock method saved on this device.");}catch(e){setStatus(e instanceof Error?e.message:"Could not save lock method.");}};
 const remove=()=>{try{const service=api();if(!service)throw Error("The session-lock service is unavailable.");service.remove();setStartup(false);setConfigured(false);setMode("pin");setStatus("Local session lock removed.");}catch(e){setStatus(e instanceof Error?e.message:"Could not remove lock.");}};
 const lockNow=()=>{if(!api()?.lock())setStatus("Save a lock method first.");};
 return <section className="wlk-card"><h2>Lock &amp; Security</h2><p>Set a local lock screen for casual privacy when WebOS is left unattended.</p>
 <label>Lock method<select value={mode} onChange={e=>{setMode(e.target.value);setPattern([]);}}><option value="pin">PIN / passcode</option><option value="pattern">3×3 pattern</option><option value="swipe">Swipe to unlock (no passcode)</option></select></label>
 {mode==="pin"&&<label>New PIN<input type="password" inputMode="numeric" autoComplete="new-password" maxLength={64} value={pin} onChange={e=>setPin(e.target.value)} placeholder="At least 4 characters"/></label>}
 {mode==="pattern"&&<div><p>Select at least four dots in the order you want to connect them.</p><div className="wlk-pattern">{Array.from({length:9},(_,i)=><button type="button" key={i} className={pattern.includes(i+1)?"selected":""} aria-label={"Pattern dot "+(i+1)} onClick={()=>setPattern(v=>v.includes(i+1)?v:[...v,i+1])}>{pattern.includes(i+1)?pattern.indexOf(i+1)+1:""}</button>)}</div><button className="wlk-secondary" onClick={()=>setPattern([])}>Clear pattern</button></div>}
 <label className="wlk-toggle"><span><strong>Lock WebOS at startup</strong><small>Shows the lock screen after the desktop initializes.</small></span><input type="checkbox" checked={startup} onChange={e=>toggleStartup(e.target.checked)}/></label>
 <div className="wlk-actions"><button onClick={()=>void save()}>Save lock method</button><button className="wlk-secondary" onClick={lockNow} disabled={!configured}>Lock now</button><button className="wlk-danger" onClick={remove} disabled={!configured}>Remove lock</button></div>
 <p role="status" aria-live="polite">{status}</p>
 <small><strong>Security limitation:</strong> The PIN/pattern verifier is locally hashed, but this lock does not encrypt files, protect browser developer tools, or replace your device account lock. Swipe mode provides no authentication.</small>
 </section>;
}