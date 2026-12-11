import {useEffect,useState} from "react";
import {SparkOSKernelAPI,type KernelComponentId,type KernelInstanceInfo} from "../runtime/KernelAPI";
import "./UnkernelSettings.css";
type Config={cpus:number;memoryMiB:number;network:boolean;worker:boolean;jit:boolean;graphics:boolean;vulkan:boolean;wayland:boolean;wispServers:string};
const KEY="webos-unkernel-settings";
const DEFAULTS:Config={cpus:1,memoryMiB:768,network:true,worker:true,jit:true,graphics:true,vulkan:true,wayland:true,wispServers:"wss://flareos-wisp-relay.openfiddles.workers.dev/wisp/"};
function read():Config{try{return{...DEFAULTS,...JSON.parse(localStorage.getItem(KEY)||"{}")}}catch{return{...DEFAULTS}}}
export function UnkernelSettings(){
 const[value,setValue]=useState<Config>(read),[status,setStatus]=useState("Changes apply the next time Unkernel starts.");
 const[instances,setInstances]=useState<KernelInstanceInfo[]>([]),[instanceId,setInstanceId]=useState("default");
 const[gpuStatus,setGpuStatus]=useState("Checking browser graphics capabilities…"),[installing,setInstalling]=useState<KernelComponentId|null>(null);
 const[installStatus,setInstallStatus]=useState("Start Unkernel to install Linux components.");
 const isolated=window.crossOriginIsolated===true&&typeof SharedArrayBuffer!=="undefined",components=SparkOSKernelAPI.getComponentCatalog();
 const update=<K extends keyof Config>(key:K,next:Config[K])=>setValue(current=>({...current,[key]:next}));
 const refreshRuntime=async()=>{
  const available=SparkOSKernelAPI.listInstances();setInstances(available);
  const selected=available.some(item=>item.id===instanceId)?instanceId:(available[0]?.id||"default");
  if(selected!==instanceId)setInstanceId(selected);
  try{const caps=await SparkOSKernelAPI.getCapabilities(selected),g=caps.guest;setGpuStatus("Host: "+(caps.host.webgpu?"WebGPU available":"WebGPU unavailable")+" · "+(caps.host.webgl2?"WebGL2 available":"WebGL2 unavailable")+". Guest: "+(g?("OpenGL "+(g.gl?"on":"off")+" · Vulkan "+(g.vk?"on":"off")):"not started")+".")}
  catch{setGpuStatus("Graphics capability information is unavailable.")}
 };
 useEffect(()=>{
  setValue(read());
  const onStorage=(e:StorageEvent)=>{if(e.key===KEY)setValue(read())};
  window.addEventListener("storage",onStorage);
  return()=>window.removeEventListener("storage",onStorage);
 },[]);
 useEffect(()=>{
  const refresh=()=>{void refreshRuntime()};
  window.addEventListener("webos:vm-state",refresh);
  const timer=window.setInterval(refresh,2000);refresh();
  return()=>{window.removeEventListener("webos:vm-state",refresh);window.clearInterval(timer)}
 },[instanceId]);
 const save=()=>{
  const servers=value.wispServers.split(/[\n,]+/).map(x=>x.trim()).filter(Boolean);
  const valid=servers.length>0&&servers.every(x=>{try{const u=new URL(x);return u.protocol==="wss:"&&!!u.hostname&&!u.username&&!u.password}catch{return false}});
  if(!valid){setStatus("Enter one or more valid secure wss:// relay URLs.");return}
  if(value.cpus>1&&!(isolated&&value.worker)){setStatus("Multi-CPU mode requires cross-origin isolation, SharedArrayBuffer, and Web Workers.");return}
  const next={...value,cpus:Math.max(1,Math.min(16,Math.round(value.cpus))),memoryMiB:Math.max(256,Math.min(8192,Math.round(value.memoryMiB))),wispServers:servers.join(",")};
  try{localStorage.setItem(KEY,JSON.stringify(next));window.dispatchEvent(new CustomEvent("webos:unkernel-settings-changed",{detail:next}));setValue(next);setStatus("Saved. Restart Unkernel to apply the new configuration.")}catch{setStatus("Could not save Unkernel settings in this browser.")}
 };
 const reset=()=>{setValue({...DEFAULTS});setStatus("Defaults loaded. Select Save to apply them.")};
 const install=async(id:KernelComponentId)=>{
  if(!instances.some(x=>x.id===instanceId&&x.running)){setInstallStatus("Start the selected Debian guest first.");return}
  setInstalling(id);setInstallStatus("Preparing "+id+" installation…");
  try{const result=await SparkOSKernelAPI.installComponent(id,instanceId,message=>setInstallStatus(message));setInstallStatus("Installed "+result.component+". Packages: "+result.packages.join(", ")+".")}
  catch(error){setInstallStatus("Installation failed: "+(error instanceof Error?error.message:String(error)))}
  finally{setInstalling(null);void refreshRuntime()}
 };
 return <section className="wuk-card">
  <div><h2>Unkernel · Debian guest</h2><p>Configure the Linux virtual machine before its next boot. Running guests are not interrupted.</p></div>
  <label>Virtual CPU cores<select value={value.cpus} onChange={e=>update("cpus",Number(e.target.value))}>{[1,2,4,8,16].map(n=><option key={n} value={n} disabled={n>1&&!(isolated&&value.worker)}>{n} {n===1?"CPU · compatible mode":"CPUs"}</option>)}</select></label>
  <small>{isolated?"Cross-origin isolation is available.":"Multi-CPU mode is unavailable: this page does not expose cross-origin isolated shared memory."}</small>
  <label>Guest memory<select value={value.memoryMiB} onChange={e=>update("memoryMiB",Number(e.target.value))}>{[512,768,1024,1536,2048,3072,4096,6144,8192].map(n=><option key={n} value={n}>{n>=1024?(n/1024)+" GB":n+" MB"}</option>)}</select></label>
  <label className="wuk-toggle"><span><strong>Guest OpenGL / virtio-GPU</strong><small>Request Unkernel guest graphics support. Actual acceleration depends on its GPU backend.</small></span><input type="checkbox" checked={value.graphics} onChange={e=>update("graphics",e.target.checked)}/></label>
  <label className="wuk-toggle"><span><strong>Guest Vulkan</strong><small>Request Vulkan support when browser WebGPU is available.</small></span><input type="checkbox" checked={value.vulkan} onChange={e=>update("vulkan",e.target.checked)}/></label>
  <label className="wuk-toggle"><span><strong>Wayland integration</strong><small>Enable Unkernel's Wayland/shared-memory boot option.</small></span><input type="checkbox" checked={value.wayland} onChange={e=>update("wayland",e.target.checked)}/></label>
  <section className="wuk-subcard"><div className="wuk-subhead"><strong>GPU capability</strong><button type="button" className="secondary" onClick={()=>void refreshRuntime()}>Refresh</button></div><p>{gpuStatus}</p><small>WebGPU is a host-browser capability. It does not by itself guarantee direct GPU passthrough into Debian.</small></section>
  <label>Wisp relay servers<textarea rows={3} value={value.wispServers} onChange={e=>update("wispServers",e.target.value)} spellCheck={false}/></label><small>Use secure wss:// relay addresses, separated by commas or new lines.</small>
  <label className="wuk-toggle"><span><strong>Enable guest networking</strong><small>Allow network access through the configured relay.</small></span><input type="checkbox" checked={value.network} onChange={e=>update("network",e.target.checked)}/></label>
  <label className="wuk-toggle"><span><strong>Run in a Web Worker</strong><small>Keep guest execution off the main UI thread where supported.</small></span><input type="checkbox" checked={value.worker} onChange={e=>update("worker",e.target.checked)}/></label>
  <label className="wuk-toggle"><span><strong>Enable JIT compilation</strong><small>May improve guest performance on compatible browsers.</small></span><input type="checkbox" checked={value.jit} onChange={e=>update("jit",e.target.checked)}/></label>
  <section className="wuk-subcard"><div><h3>Linux components</h3><p>Install approved Debian desktop and graphics packages through SparkOS KernelAPI. The guest must be running with networking enabled.</p></div>
   <label>Target Debian guest<select value={instanceId} onChange={e=>setInstanceId(e.target.value)}>{instances.length?instances.map(x=><option key={x.id} value={x.id}>{x.name} · {x.state}</option>):<option value="default">Default Unkernel guest · not detected</option>}</select></label>
   <div className="wuk-components">{components.map(c=><article className="wuk-component" key={c.id}><div><strong>{c.name}</strong><p>{c.description}</p><small>{c.note}</small><small>Packages: {c.packages.join(", ")}</small></div><button type="button" disabled={!!installing||!value.network||!instances.some(x=>x.id===instanceId&&x.running)} onClick={()=>void install(c.id)}>{installing===c.id?"Installing…":"Install"}</button></article>)}</div>
   <p className="wuk-status" role="status" aria-live="polite">{installStatus}</p>
  </section>
  <div className="wuk-actions"><button onClick={save}>Save Unkernel settings</button><button className="secondary" onClick={reset}>Restore defaults</button></div>
  <p className="wuk-status" role="status" aria-live="polite">{status}</p>
 </section>
}
