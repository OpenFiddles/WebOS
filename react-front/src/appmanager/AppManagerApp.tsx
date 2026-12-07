import { useEffect, useState } from "react";
import "./AppManagerApp.css";

type AppRecord={id:string;name?:string;description?:string;icon?:string;runtimeType?:string;builtin?:boolean;dock?:boolean};
declare global { interface Window { WebOSAppRegistry?: { all:()=>AppRecord[]; unregister:(id:string)=>boolean; isBuiltin:(id:string)=>boolean; launch:(id:string)=>unknown }; } }

export function AppManagerApp(){
 const [apps,setApps]=useState<AppRecord[]>([]);
 const [busy,setBusy]=useState("");
 const [status,setStatus]=useState("Loading installed applications…");
 const refresh=()=>{
  const items=window.WebOSAppRegistry?.all?.()||[];
  setApps(items.map(app=>({...app,builtin:window.WebOSAppRegistry?.isBuiltin?.(app.id)||false})).sort((a,b)=>String(a.name||a.id).localeCompare(String(b.name||b.id))));
  setStatus(items.length+" applications registered.");
 };
 useEffect(()=>{refresh();const update=()=>refresh();window.addEventListener("webos:apps-changed",update);return()=>window.removeEventListener("webos:apps-changed",update);},[]);
 const uninstall=async(app:AppRecord)=>{
  if(app.builtin)return;
  if(!window.confirm("Uninstall "+(app.name||app.id)+"? Its application package will be removed."))return;
  setBusy(app.id);
  try{
   if(window.WebOSWASM?.listApps){const packages=await window.WebOSWASM.listApps();if(packages.some(item=>item.id===app.id)){await window.WebOSWASM.uninstallApp(app.id);}else window.WebOSAppRegistry?.unregister(app.id);}
   else window.WebOSAppRegistry?.unregister(app.id);
   refresh();setStatus("Uninstalled "+(app.name||app.id)+".");
  }catch(error){setStatus(error instanceof Error?error.message:"Could not uninstall the application.");}
  finally{setBusy("");}
 };
 return <section className="webos-app-manager">
  <header><div><strong>Application Manager</strong><small>Manage built-in and installed WebOS applications.</small></div><button type="button" onClick={refresh}>Refresh</button></header>
  <div className="am-summary"><strong>{apps.length}</strong><span>registered applications</span></div>
  <div className="am-list">{apps.map(app=><article className="am-app" key={app.id}>
   <div className="am-icon">{app.icon||"🧩"}</div><div className="am-info"><strong>{app.name||app.id}</strong><code>{app.id}</code><small>{app.description||"No description"} · {app.runtimeType||"native"}</small></div>
   {app.builtin?<span className="am-builtin">Built-in</span>:<button type="button" disabled={busy===app.id} onClick={()=>void uninstall(app)}>{busy===app.id?"Removing…":"Uninstall"}</button>}
  </article>)}</div>
  <footer role="status">{status}</footer>
 </section>;
}
