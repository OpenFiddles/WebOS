export type KernelComponentId = "wayland" | "x11" | "xwayland" | "mesa" | "vulkan";
export type KernelComponent = {id:KernelComponentId;name:string;description:string;packages:string[];note:string};
const COMPONENTS:KernelComponent[]=[
{id:"wayland",name:"Wayland",description:"Weston compositor and core Wayland libraries.",packages:["weston","wayland-protocols","libwayland-client0","libwayland-cursor0","libwayland-egl1","libwayland-server0"],note:"Installs a Wayland compositor; a SparkOS window bridge is a separate feature."},
{id:"x11",name:"X11 / Xorg",description:"X.Org server, X initialization tools, and basic X11 utilities.",packages:["xserver-xorg-core","xinit","x11-xserver-utils","xauth","xterm"],note:"Installs the X11 server stack; display output still needs a supported guest display path."},
{id:"xwayland",name:"XWayland",description:"Run X11 applications under a Wayland compositor.",packages:["xwayland"],note:"Requires a working Wayland compositor."},
{id:"mesa",name:"Mesa / OpenGL",description:"Mesa OpenGL and EGL userspace drivers and diagnostic tools.",packages:["mesa-utils","libgl1-mesa-dri","libegl1-mesa","mesa-va-drivers"],note:"Does not guarantee host GPU passthrough or hardware acceleration."},
{id:"vulkan",name:"Vulkan tools & drivers",description:"Vulkan loader, Mesa Vulkan drivers, and vulkaninfo.",packages:["libvulkan1","mesa-vulkan-drivers","vulkan-tools"],note:"Acceleration depends on Unkernel's guest GPU backend; software rendering may be used."}
];
type RuntimeHandle={id?:string;name?:string;isRunning?:()=>boolean;getState?:()=>Record<string,unknown>;getDiagnostics?:()=>Record<string,unknown>;installComponent?:(id:KernelComponentId,onStatus?:(message:string)=>void)=>Promise<{component:KernelComponentId;packages:string[];output:string}>;scanLinuxApps?:()=>Promise<LinuxAppDefinition[]>;launchLinuxApp?:(app:LinuxAppDefinition)=>Promise<{started:boolean;message:string}>};
export type LinuxAppDefinition={id:string;name:string;description:string;icon:string;category:"Linux Apps";linuxApp:true;instanceId:string;desktopFile:string;exec:string;terminal:boolean};
export type KernelInstanceInfo={id:string;name:string;running:boolean;state:string};
export type SparkOSKernelAPIType={
 version:"1.0.0";getComponentCatalog:()=>KernelComponent[];listInstances:()=>KernelInstanceInfo[];
 getCapabilities:(instanceId?:string)=>Promise<{host:{webgl2:boolean;webgpu:boolean;sharedArrayBuffer:boolean;crossOriginIsolated:boolean};guest:Record<string,unknown>|null;running:boolean}>;
 installComponent:(id:KernelComponentId,instanceId?:string,onStatus?:(message:string)=>void)=>Promise<{component:KernelComponentId;packages:string[];output:string}>;scanLinuxApps:(instanceId?:string)=>Promise<LinuxAppDefinition[]>;launchLinuxApp:(app:LinuxAppDefinition)=>Promise<{started:boolean;message:string}>
};
declare global{interface Window{WebOSUnkernelRuntimes?:Map<string,Record<string,unknown>>;SparkOSKernelAPI?:SparkOSKernelAPIType}}
function entries():Array<[string,RuntimeHandle]>{const map=window.WebOSUnkernelRuntimes;return map instanceof Map?Array.from(map.entries()).map(([id,value])=>[id,value as RuntimeHandle]):[]}
let hostCapabilitiesPromise:Promise<{webgl2:boolean;webgpu:boolean;sharedArrayBuffer:boolean;crossOriginIsolated:boolean}>|null=null;
function getHostCapabilities(){
 if(!hostCapabilitiesPromise)hostCapabilitiesPromise=(async()=>{
  const canvas=document.createElement("canvas"),webgl2=!!canvas.getContext("webgl2");
  const gpu=(navigator as Navigator&{gpu?:{requestAdapter?:()=>Promise<unknown>}}).gpu;let webgpu=false;
  if(typeof gpu?.requestAdapter==="function"){try{webgpu=!!(await gpu.requestAdapter())}catch{}}
  return{webgl2,webgpu,sharedArrayBuffer:typeof SharedArrayBuffer!=="undefined",crossOriginIsolated:window.crossOriginIsolated===true};
 })();
 return hostCapabilitiesPromise;
}
const api:SparkOSKernelAPIType={
 version:"1.0.0",
 getComponentCatalog:()=>COMPONENTS.map(item=>({...item,packages:[...item.packages]})),
 listInstances:()=>entries().map(([id,r])=>{let running=false,state="Unavailable";try{running=!!r.isRunning?.();state=String(r.getState?.().state||(running?"Running":"Stopped"))}catch{}return{id,name:r.name||(id==="default"?"Unkernel · Debian 13":"Debian guest "+id),running,state}}),
 async getCapabilities(instanceId="default"){
  const host=await getHostCapabilities();
  const r=entries().find(([id])=>id===instanceId)?.[1];let guest:Record<string,unknown>|null=null;
  try{const d=r?.getDiagnostics?.();guest=d&&typeof d.graphics==="object"?d.graphics as Record<string,unknown>:null}catch{}
  return{host,guest,running:!!r?.isRunning?.()}
 },
 async scanLinuxApps(instanceId="default") { const r=entries().find(([key])=>key===instanceId)?.[1]; if(!r?.isRunning?.()) throw new Error("Start the Debian guest before scanning installed applications."); if(typeof r.scanLinuxApps!=="function") throw new Error("This Unkernel runtime does not support Linux application discovery yet."); return r.scanLinuxApps(); },
 async launchLinuxApp(app) { const r=entries().find(([key])=>key===app.instanceId)?.[1]; if(!r?.isRunning?.()) throw new Error("The Debian guest is not running."); if(typeof r.launchLinuxApp!=="function") throw new Error("This Unkernel runtime does not support Linux application launching yet."); return r.launchLinuxApp(app); },
 async installComponent(id,instanceId="default",onStatus){
  if(!COMPONENTS.some(c=>c.id===id))throw new Error("Unknown KernelAPI component: "+String(id));
  const r=entries().find(([key])=>key===instanceId)?.[1];
  if(!r)throw new Error("That Unkernel instance is not registered. Open Unkernel and wait for Debian to start.");
  if(!r.isRunning?.())throw new Error("The selected Debian guest is not running.");
  if(typeof r.installComponent!=="function")throw new Error("This Unkernel runtime does not support KernelAPI package installation. Restart the guest after updating SparkOS.");
  return r.installComponent(id,onStatus)
 }
};
if(typeof window!=="undefined")window.SparkOSKernelAPI=api;
export const SparkOSKernelAPI=api;
