import { useCallback,useEffect,useRef,useState } from "react";
import { BootExperience } from "./BootExperience";
import { DesktopSurface } from "./DesktopSurface";
import { MobileSurface } from "./MobileSurface";
import { installAppRuntime } from "../runtime/AppRuntime";
import { VMManagerPage } from "../vm/VMManagerPage";
type LaunchParams={files?:Array<{getFile:()=>Promise<File>}>};
function loadWasmRuntime(): Promise<void> {
 if (window.WebOSWASM) return Promise.resolve();
 return new Promise((resolve,reject)=>{
  const script=document.createElement("script");
  script.src="/js/os/desktop/WASMRuntime.js";
  script.async=true;
  script.dataset.webosWasmRuntime="true";
  script.onload=()=>window.WebOSWASM?resolve():reject(new Error("WASM runtime loaded without registering its API."));
  script.onerror=()=>reject(new Error("WASM runtime could not be loaded."));
  document.head.append(script);
 });
}
declare global{interface Window{__SPARKOS_PORTABLE__?:boolean;WebOSInterfaceMode?:{apply:(mode:string)=>{layout:string;formFactor:string}};launchQueue?:{setConsumer:(consumer:(params:LaunchParams)=>void|Promise<void>)=>void};WebOSHostImport?:{importFiles:(files:File[])=>Promise<unknown>}}}
export function Desktop(){
 const vmManagerMode = /^\/vm\/?$/.test(location.pathname);
 const pendingFiles=useRef<File[]>([]);
 const[desktopReady,setDesktopReady]=useState(false),[bootError,setBootError]=useState(""),[runtimeReady,setRuntimeReady]=useState(false);
 const mobileMode=new URLSearchParams(location.search).get("mode")==="mobile"||location.pathname==="/mobile";
 const importFiles=useCallback(async(files:File[])=>{if(!files.length)return;if(window.WebOSHostImport?.importFiles)await window.WebOSHostImport.importFiles(files);else pendingFiles.current.push(...files);},[]);
 useEffect(()=>{if(!desktopReady)return;let cancelled=false;const start=async()=>{try{
  document.body.dataset.webosMode=mobileMode?"mobile":new URLSearchParams(location.search).get("mode")==="hybrid"?"hybrid":"desktop";
  document.body.dataset.webosFormFactor=mobileMode?(window.innerWidth<=600?"phone":"tablet"):"desktop";
  installAppRuntime();
  let wasmReady=false;
  try{await loadWasmRuntime();await window.WebOSWASM?.restoreApps?.();wasmReady=true;}catch(error){console.warn("[WebOS WASM] Runtime restore unavailable; saved app windows are being preserved:",error);}
  if(cancelled)return;
  if(wasmReady)await window.WebOSAppRegistry?.restoreWindows?.();
  if(cancelled)return;
  window.WebOSAppRegistry?.render();
  setRuntimeReady(true);
 }catch(error){if(!cancelled)setBootError(error instanceof Error?error.message:String(error));}};void start();return()=>{cancelled=true;};},[desktopReady,mobileMode]);
 useEffect(()=>{if(window.launchQueue?.setConsumer)window.launchQueue.setConsumer(async params=>{const files:File[]=[];for(const handle of params.files||[]){try{files.push(await handle.getFile());}catch(error){console.warn("WebOS file launch failed",error);}}await importFiles(files);});const p=new URLSearchParams(location.search);if(p.has("title")||p.has("text")||p.has("url")){const text=["Title: "+(p.get("title")||""),p.get("text")||"",p.get("url")||""].filter(Boolean).join("\n");void importFiles([new File([text],"Shared-content.txt",{type:"text/plain"})]);}if(!window.__SPARKOS_PORTABLE__&&"serviceWorker"in navigator){navigator.serviceWorker.register("/sw.js",{updateViaCache:"none"}).then(registration=>registration.update()).catch(error=>console.warn("[WebOS PWA]",error));navigator.serviceWorker.addEventListener("controllerchange",()=>{if(!sessionStorage.getItem("webos-sw-reloaded")){sessionStorage.setItem("webos-sw-reloaded","1");location.reload();}});}},[importFiles]);
 if (vmManagerMode) return <VMManagerPage/>;
 return <>{!desktopReady&&<BootExperience onContinue={()=>setDesktopReady(true)}/ >}{desktopReady&&(mobileMode?<MobileSurface runtimeReady={runtimeReady} bootError={bootError}/>:<DesktopSurface runtimeReady={runtimeReady} bootError={bootError}/>)}</>;
}