import { useEffect, useMemo, useRef, useState } from "react";
import "./AppCreatorApp.css";

type RuntimeType = "js" | "wasm" | "both";
type Project = { id:string; name:string; icon:string; description:string; dock:boolean; runtimeType:RuntimeType; entry:string; modules:string[] };
type ModuleRecord = { id:string; name:string; version?:string; description?:string; source?:string; kind?:string };
type WasmApi = {
  installProject:(manifest:Project, project:{jsSource:string;css:string;wasmBytes:ArrayBuffer|null;files:Record<string,unknown>})=>Promise<any>;
  importProject:(bundle:any)=>Promise<any>;
  exportProject:(id:string)=>Promise<any>;
  listApps:()=>Promise<any[]>;
  listModules:()=>Promise<ModuleRecord[]>;
  saveModule:(module:ModuleRecord)=>Promise<ModuleRecord>;
  getModule:(id:string)=>Promise<ModuleRecord|null>;
  uninstallApp:(id:string)=>Promise<void>;
  restoreApps?:()=>Promise<number>;
  launch?:(id:string)=>Promise<HTMLElement|null>;
};
declare global { interface Window { WebOSWASM?:WasmApi; WabtModule?:any; } }

const STARTER = `// Your handler receives the SparkOS app API and launch argument.
const panel = document.createElement("section");
panel.className = "my-app";
panel.innerHTML = "<h2>Hello, SparkOS!</h2><p>Your app is ready.</p>";
return window.createWindow("My App", panel);`;
const WAT_STARTER = `(module
  (func (export "_start")
    nop
  )
)`;
const DEFAULT_C: string = `#include <stdint.h>
int main(void) {
  return 0;
}`;
const blankProject = ():Project => ({id:"com.example.myapp",name:"My SparkOS App",icon:"🧩",description:"A custom SparkOS application",dock:true,runtimeType:"js",entry:"_start",modules:[]});
function download(name:string, value:BlobPart, type:string) {
  const url=URL.createObjectURL(new Blob([value],{type}));
  const anchor=document.createElement("a");anchor.href=url;anchor.download=name;anchor.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1200);
}
export function AppCreatorApp() {
  const [project,setProject]=useState<Project>(blankProject);
  const [jsSource,setJsSource]=useState(STARTER);
  const [css,setCss]=useState("");
  const [cSource,setCSource]=useState(DEFAULT_C);
  const [watSource,setWatSource]=useState(WAT_STARTER);
  const [wasmBytes,setWasmBytes]=useState<ArrayBuffer|null>(null);
  const [wasmName,setWasmName]=useState("");
  const [tab,setTab]=useState("project");
  const [status,setStatus]=useState("Ready. Create a project, then install or export it.");
  const [busy,setBusy]=useState(false);
  const [apps,setApps]=useState<any[]>([]);
  const [modules,setModules]=useState<ModuleRecord[]>([]);
  const [moduleDraft,setModuleDraft]=useState({id:"com.example.helper",name:"Helper module",source:"return { double: value => value * 2 };"}); 
  const fileRef=useRef<HTMLInputElement>(null);
  const update=(key:keyof Project,value:any)=>setProject(current=>({...current,[key]:value}));
  const refresh=async()=>{
    if(!window.WebOSWASM){setStatus("The SparkOS package runtime is unavailable. Refresh SparkOS and try again.");return;}
    try{const [installed,available]=await Promise.all([window.WebOSWASM.listApps(),window.WebOSWASM.listModules()]);setApps(installed||[]);setModules(available||[]);}catch(error){setStatus(error instanceof Error?error.message:String(error));}
  };
  useEffect(()=>{void refresh();},[]);
  const validId=/^[a-z0-9][a-z0-9._-]{1,63}$/;
  const validation=useMemo(()=>{
    if(!validId.test(project.id))return "App ID must be 2–64 lowercase letters, numbers, dots, underscores or hyphens.";
    if(!project.name.trim())return "Enter an app display name.";
    if((project.runtimeType==="js"||project.runtimeType==="both")&&!jsSource.trim())return "JavaScript source is required.";
    if((project.runtimeType==="wasm"||project.runtimeType==="both")&&!wasmBytes)return "Choose a compiled .wasm binary.";
    return "";
  },[project,jsSource,wasmBytes]);
  const runAction=async(action:()=>Promise<void>)=>{setBusy(true);try{await action();}catch(error){setStatus(error instanceof Error?error.message:String(error));}finally{setBusy(false);}};
  const install=()=>runAction(async()=>{
    if(validation)throw Error(validation);
    if(!window.WebOSWASM)throw Error("SparkOS package runtime is unavailable.");
    if(project.runtimeType!=="wasm")new Function("api","argument",jsSource);
    const record=await window.WebOSWASM.installProject({...project,modules:[...new Set(project.modules)]},{jsSource,css,wasmBytes,files:{"main.c":cSource,"main.wat":watSource,"styles.css":css}});
    setStatus("Installed "+record.name+" ("+record.runtimeType+"). Saved in browser IndexedDB.");
    await refresh();window.WebOSAppRegistry?.launch?.(record.id);
  });
  const exportProject=()=>runAction(async()=>{
    if(validation)throw Error(validation);
    const bundle:any={format:"webos-xip",version:2,manifest:project,entry:{type:project.runtimeType,handler:"main.js",binary:"main.wasm"},files:{"main.js":jsSource,"main.wasm":wasmBytes?Array.from(new Uint8Array(wasmBytes)):null,"main.c":cSource,"main.wat":watSource,"styles.css":css},modules:[],metadata:{createdAt:new Date().toISOString(),minimumWebOSVersion:"1.0"}};
    for(const id of project.modules){const mod=await window.WebOSWASM?.getModule(id);if(mod?.source)bundle.modules.push(mod);}
    download(project.id+".xip",JSON.stringify(bundle,null,2),"application/x-webos-xip+json");
    setStatus("Exported "+project.id+".xip");
  });
  const importProject=(file:File)=>runAction(async()=>{
    if(!window.WebOSWASM)throw Error("SparkOS package runtime is unavailable.");
    const bundle=JSON.parse(await file.text());
    if(bundle.format!=="webos-xip"||![1,2].includes(bundle.version)||!bundle.manifest)throw Error("This is not a supported SparkOS .xip package.");
    const m=bundle.manifest;
    setProject({...blankProject(),...m,runtimeType:m.runtimeType||"js",modules:Array.isArray(m.modules)?m.modules:[]});
    setJsSource(bundle.files?.["main.js"]||"");setCss(bundle.files?.["styles.css"]||"");
    setCSource(bundle.files?.["main.c"]||"");setWatSource(bundle.files?.["main.wat"]||"");
    const binary=bundle.files?.["main.wasm"];
    setWasmBytes(Array.isArray(binary)?new Uint8Array(binary).buffer:null);setWasmName(binary?"Imported binary":"");
    for(const mod of bundle.modules||[])await window.WebOSWASM.saveModule(mod);
    setTab("project");setStatus("Imported "+file.name+". Review the project before installing.");
    await refresh();
  });
  const compileWat=()=>runAction(async()=>{
    if(!watSource.trim())throw Error("Enter WAT source first.");
    let factory=window.WabtModule;
    if(!factory){await new Promise<void>((resolve,reject)=>{const script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/wabt@1.0.37/index.js";script.crossOrigin="anonymous";script.onload=()=>resolve();script.onerror=()=>reject(Error("Could not load WABT. Check your connection."));document.head.appendChild(script);});factory=window.WabtModule;}
    if(!factory)throw Error("WABT did not expose its browser API.");
    const wabt=await factory();const module=wabt.parseWat("app.wat",watSource);module.resolveNames();module.validate();
    const result=module.toBinary({log:false,write_debug_names:true});const bytes=new Uint8Array(result.buffer);await WebAssembly.compile(bytes);
    setWasmBytes(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer);setWasmName("Compiled from WAT");setStatus("WAT assembled and validated: "+bytes.length.toLocaleString()+" bytes.");module.destroy();
  });
  const saveModule=()=>runAction(async()=>{
    if(!window.WebOSWASM)throw Error("SparkOS package runtime is unavailable.");
    new Function("host",moduleDraft.source);
    const saved=await window.WebOSWASM.saveModule(moduleDraft);
    update("modules",[...new Set([...project.modules,saved.id])]);setStatus("Saved module "+saved.id);await refresh();
  });
  const importFile=(file:File)=>void importProject(file);
  return <section className="webos-appcreator">
    <header className="ac-hero"><div><span className="ac-eyebrow">SPARKOS DEVELOPER TOOLS</span><h2>App Creator</h2><p>Design, build, package and install applications for SparkOS.</p></div><span className="ac-mark">✦</span></header>
    <nav className="ac-tabs" aria-label="App Creator sections">{[["project","Project"],["javascript","JavaScript"],["wasm","WebAssembly"],["modules","Modules"],["packages","Installed apps"]].map(([id,label])=><button key={id} type="button" className={tab===id?"active":""} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</nav>
    <div className="ac-workspace">
      {tab==="project"&&<section className="ac-panel"><div className="ac-section-heading"><div><h3>Project identity</h3><p>Give your application a name and package identifier.</p></div><span className="ac-chip">XIP v2</span></div>
        <div className="ac-fields"><label>App ID<input value={project.id} onChange={e=>update("id",e.target.value.toLowerCase())} spellCheck={false}/><small>Example: com.example.myapp</small></label><label>Display name<input value={project.name} onChange={e=>update("name",e.target.value)}/></label><label>Icon<input value={project.icon} maxLength={8} onChange={e=>update("icon",e.target.value)}/></label><label>Runtime<select value={project.runtimeType} onChange={e=>update("runtimeType",e.target.value as RuntimeType)}><option value="js">JavaScript</option><option value="wasm">WebAssembly</option><option value="both">JavaScript + WebAssembly</option></select></label><label className="ac-wide">Description<textarea rows={3} value={project.description} onChange={e=>update("description",e.target.value)}/></label><label className="ac-check"><input type="checkbox" checked={project.dock} onChange={e=>update("dock",e.target.checked)}/> Pin app to dock</label><label>WASM entry export<input value={project.entry} onChange={e=>update("entry",e.target.value)}/></label></div>
      </section>}
      {tab==="javascript"&&<section className="ac-panel"><div className="ac-section-heading"><div><h3>JavaScript handler</h3><p>Runs as the app's entry point with the SparkOS app API.</p></div><button type="button" className="ac-secondary" onClick={()=>setJsSource(STARTER)}>Reset template</button></div><textarea className="ac-code" spellCheck={false} autoCapitalize="off" autoCorrect="off" value={jsSource} onChange={e=>setJsSource(e.target.value)} aria-label="JavaScript source"/><label className="ac-subfield">App stylesheet<textarea className="ac-code ac-css" spellCheck={false} value={css} onChange={e=>setCss(e.target.value)}/></label></section>}
      {tab==="wasm"&&<section className="ac-panel"><div className="ac-section-heading"><div><h3>WebAssembly project</h3><p>Attach a compiled module or assemble readable WAT source.</p></div><span className="ac-chip">WASM</span></div><label className="ac-file">Compiled .wasm binary<input ref={fileRef} type="file" accept=".wasm,application/wasm" onChange={async e=>{const file=e.target.files?.[0];if(file){setWasmBytes(await file.arrayBuffer());setWasmName(file.name);setStatus("Loaded "+file.name);}}}/></label><p className="ac-file-state">{wasmName||"No compiled binary selected"}</p><label className="ac-subfield">C source<textarea className="ac-code ac-code-small" spellCheck={false} value={cSource} onChange={e=>setCSource(e.target.value)}/></label><label className="ac-subfield">WebAssembly Text Format (WAT)<textarea className="ac-code ac-code-small" spellCheck={false} value={watSource} onChange={e=>setWatSource(e.target.value)}/></label><button type="button" className="ac-secondary" disabled={busy} onClick={()=>void compileWat()}>Assemble WAT → WASM</button></section>}
      {tab==="modules"&&<section className="ac-panel"><div className="ac-section-heading"><div><h3>Import modules</h3><p>Attach reusable module IDs required by this app.</p></div><button type="button" className="ac-secondary" onClick={()=>void refresh()}>Refresh</button></div><div className="ac-module-list">{modules.map(mod=><label key={mod.id}><input type="checkbox" checked={project.modules.includes(mod.id)} onChange={e=>update("modules",e.target.checked?[...project.modules,mod.id]:project.modules.filter(id=>id!==mod.id))}/><span><strong>{mod.name}</strong><small>{mod.id} · {mod.kind||"module"}</small></span></label>)}</div><div className="ac-module-editor"><h4>Create custom module</h4><div className="ac-fields"><label>Module ID<input value={moduleDraft.id} onChange={e=>setModuleDraft({...moduleDraft,id:e.target.value})}/></label><label>Name<input value={moduleDraft.name} onChange={e=>setModuleDraft({...moduleDraft,name:e.target.value})}/></label></div><textarea className="ac-code ac-code-small" value={moduleDraft.source} onChange={e=>setModuleDraft({...moduleDraft,source:e.target.value})} spellCheck={false}/><button type="button" className="ac-secondary" disabled={busy} onClick={()=>void saveModule()}>Save module and attach</button></div></section>}
      {tab==="packages"&&<section className="ac-panel"><div className="ac-section-heading"><div><h3>Installed applications</h3><p>Packages saved by the SparkOS app runtime.</p></div><button type="button" className="ac-secondary" onClick={()=>void refresh()}>Refresh</button></div><div className="ac-installed">{apps.map(app=><div key={app.id}><span className="ac-app-icon">{app.icon||"▣"}</span><span><strong>{app.name||app.id}</strong><small>{app.id} · {app.runtimeType||"WASM"}</small></span><button type="button" className="ac-secondary" onClick={()=>void runAction(async()=>{if(!window.WebOSWASM)throw Error("SparkOS package runtime is unavailable.");const pkg=await window.WebOSWASM.exportProject(app.id);download(app.id+".xip",JSON.stringify(pkg,null,2),"application/json");setStatus("Exported "+app.id+".xip");})}>Export</button><button type="button" className="ac-danger" onClick={()=>void runAction(async()=>{if(!window.confirm("Uninstall "+(app.name||app.id)+"?"))return;await window.WebOSWASM?.uninstallApp(app.id);setStatus("Uninstalled "+app.id);await refresh();})}>Uninstall</button></div>)}{!apps.length&&<p className="ac-empty">No custom packages installed yet.</p>}</div></section>}
    </div>
    <footer className="ac-footer"><div className="ac-status" role="status" aria-live="polite"><span className="ac-status-dot"/>{status}</div><div className="ac-actions"><label className="ac-secondary ac-import">Import .xip<input type="file" accept=".xip,.json,application/json" onChange={e=>{const file=e.target.files?.[0];if(file)importFile(file);e.target.value="";}}/></label><button type="button" className="ac-secondary" disabled={busy} onClick={()=>void exportProject()}>Export .xip</button><button type="button" className="ac-primary" disabled={busy||!!validation} title={validation||"Install app"} onClick={()=>void install()}>{busy?"Working…":"Install app"}</button></div>{validation&&<small className="ac-validation">{validation}</small>}</footer>
  </section>;
}
