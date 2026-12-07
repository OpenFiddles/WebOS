import { useEffect, useState } from "react";
import "./UnkernelSettings.css";
type Config = { cpus:number; memoryMiB:number; network:boolean; worker:boolean; jit:boolean; wispServers:string };
const KEY = "webos-unkernel-settings";
const DEFAULTS:Config = { cpus:1, memoryMiB:768, network:true, worker:true, jit:true, wispServers:"wss://flareos-wisp-relay.openfiddles.workers.dev/wisp/" };
function read():Config { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { ...DEFAULTS }; } }
export function UnkernelSettings() {
 const [value,setValue]=useState<Config>(read);
 const [status,setStatus]=useState("Changes apply the next time Unkernel starts.");
 const isolated=window.crossOriginIsolated===true&&typeof SharedArrayBuffer!=="undefined";
 const update=<K extends keyof Config>(key:K,next:Config[K])=>setValue(current=>({...current,[key]:next}));
 useEffect(()=>{setValue(read());const onStorage=(event:StorageEvent)=>{if(event.key===KEY)setValue(read());};window.addEventListener("storage",onStorage);return()=>window.removeEventListener("storage",onStorage);},[]);
 const save=()=>{
  const servers=value.wispServers.split(/[\n,]+/).map(item=>item.trim()).filter(Boolean);
  const valid=servers.length>0&&servers.every(item=>{try{const url=new URL(item);return url.protocol==="wss:"&&!!url.hostname&&!url.username&&!url.password;}catch{return false;}});
  if(!valid){setStatus("Enter one or more valid secure wss:// relay URLs.");return;}
  if(value.cpus>1&&!(isolated&&value.worker)){setStatus("Multi-CPU mode requires cross-origin isolation, SharedArrayBuffer, and Web Workers.");return;}
  const next={...value,cpus:Math.max(1,Math.min(16,Math.round(value.cpus))),memoryMiB:Math.max(256,Math.min(8192,Math.round(value.memoryMiB))),wispServers:servers.join(",")};
  try{localStorage.setItem(KEY,JSON.stringify(next));window.dispatchEvent(new CustomEvent("webos:unkernel-settings-changed",{detail:next}));setValue(next);setStatus("Saved. Restart Unkernel to apply the new configuration.");}catch{setStatus("Could not save Unkernel settings in this browser.");}
 };
 const reset=()=>{setValue({...DEFAULTS});setStatus("Defaults loaded. Select Save to apply them.");};
 return <section className="wuk-card">
  <div><h2>Unkernel · Debian guest</h2><p>Configure the Linux virtual machine before its next boot. Running guests are not interrupted.</p></div>
  <label>Virtual CPU cores<select value={value.cpus} onChange={e=>update("cpus",Number(e.target.value))}>{[1,2,4,8,16].map(n=><option key={n} value={n} disabled={n>1&&!(isolated&&value.worker)}>{n} {n===1?"CPU · compatible mode":"CPUs"}</option>)}</select></label>
  <small>{isolated?"Cross-origin isolation is available.":"Multi-CPU mode is unavailable: this page does not expose cross-origin isolated shared memory."}</small>
  <label>Guest memory<select value={value.memoryMiB} onChange={e=>update("memoryMiB",Number(e.target.value))}>{[512,768,1024,1536,2048,3072,4096,6144,8192].map(n=><option key={n} value={n}>{n>=1024?(n/1024)+" GB":n+" MB"}</option>)}</select></label>
  <label>Wisp relay servers<textarea rows={3} value={value.wispServers} onChange={e=>update("wispServers",e.target.value)} spellCheck={false}/></label>
  <small>Use secure wss:// relay addresses, separated by commas or new lines.</small>
  <label className="wuk-toggle"><span><strong>Enable guest networking</strong><small>Allow network access through the configured relay.</small></span><input type="checkbox" checked={value.network} onChange={e=>update("network",e.target.checked)}/></label>
  <label className="wuk-toggle"><span><strong>Run in a Web Worker</strong><small>Keep guest execution off the main UI thread where supported.</small></span><input type="checkbox" checked={value.worker} onChange={e=>update("worker",e.target.checked)}/></label>
  <label className="wuk-toggle"><span><strong>Enable JIT compilation</strong><small>May improve guest performance on compatible browsers.</small></span><input type="checkbox" checked={value.jit} onChange={e=>update("jit",e.target.checked)}/></label>
  <div className="wuk-actions"><button onClick={save}>Save Unkernel settings</button><button className="secondary" onClick={reset}>Restore defaults</button></div>
  <p className="wuk-status" role="status" aria-live="polite">{status}</p>
 </section>;
}
