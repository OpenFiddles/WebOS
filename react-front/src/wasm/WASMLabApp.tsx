import { useEffect, useState } from "react";
import * as FS from "../files/FilesystemService";
import "./WASMLabApp.css";

type ImportInfo = { module: string; name: string; kind: string };
type ExportInfo = { name: string; kind: string };
type SavedModule = { id: string; name: string; version?: string; description?: string; source?: string; kind?: string };

function downloadBinary(name: string, bytes: ArrayBuffer) {
  const url=URL.createObjectURL(new Blob([bytes],{type:"application/wasm"}));
  const anchor=document.createElement("a");anchor.href=url;anchor.download=name;anchor.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1200);
}

export function WASMLabApp() {
  const [fileName,setFileName]=useState("");
  const [watSource,setWatSource]=useState('(module\n  (func (export "_start")\n    nop\n  )\n)');
  const [binary,setBinary]=useState<ArrayBuffer|null>(null);
  const [imports,setImports]=useState<ImportInfo[]>([]);
  const [exports,setExports]=useState<ExportInfo[]>([]);
  const [modules,setModules]=useState<SavedModule[]>([]);
  const [apps,setApps]=useState<any[]>([]);
  const [status,setStatus]=useState("Import a .wasm or .wat file to inspect it.");
  const [busy,setBusy]=useState(false);

  const refresh=async()=>{
    try{setModules(await window.WebOSWASM?.listModules?.()||[]);setApps(await window.WebOSWASM?.listApps?.()||[]);}
    catch(error){setStatus(error instanceof Error?error.message:"Could not load the WASM package library.");}
  };
  useEffect(()=>{void refresh();},[]);

  const inspect=async(bytes:ArrayBuffer,name:string)=>{
    const module=await WebAssembly.compile(bytes);
    setBinary(bytes);setFileName(name);
    setImports(WebAssembly.Module.imports(module));
    setExports(WebAssembly.Module.exports(module));
    setStatus("Validated "+name+" · "+bytes.byteLength.toLocaleString()+" bytes.");
  };
  const loadWabt=async()=>{
    if(!(window as any).WabtModule)await new Promise<void>((resolve,reject)=>{
      const script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/wabt@1.0.37/index.js";script.crossOrigin="anonymous";
      script.onload=()=>resolve();script.onerror=()=>reject(new Error("Could not load WABT. Check your connection."));
      document.head.appendChild(script);
    });
    if(!(window as any).WabtModule)throw new Error("WABT did not expose its browser API.");
    return (window as any).WabtModule();
  };
  const compileWat=async()=>{
    setBusy(true);
    try{
      if(!watSource.trim())throw new Error("Enter WAT source first.");
      const wabt=await loadWabt();
      const parsed=wabt.parseWat(fileName.endsWith(".wat")?fileName:"module.wat",watSource);
      parsed.resolveNames();parsed.validate();
      const result=parsed.toBinary({log:false,write_debug_names:true});
      const bytes=new Uint8Array(result.buffer);
      const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer;
      parsed.destroy();
      await inspect(buffer,fileName.endsWith(".wat")?fileName.replace(/\.wat$/i,".wasm"):"module.wasm");
    }catch(error){setStatus(error instanceof Error?error.message:"WAT compilation failed.");}
    finally{setBusy(false);}
  };
  const importFile=async(file?:File)=>{
    if(!file)return;
    setBusy(true);
    try{
      if(file.name.toLowerCase().endsWith(".wat")){setFileName(file.name);setWatSource(await file.text());setStatus("WAT source loaded. Compile it to inspect the binary.");}
      else await inspect(await file.arrayBuffer(),file.name);
    }catch(error){setStatus(error instanceof Error?error.message:"Could not inspect the selected file.");}
    finally{setBusy(false);}
  };
  const saveToFiles=async()=>{
    if(!binary)return;
    try{await FS.writeBinary("/Documents/"+fileName,new Blob([binary],{type:"application/wasm"}),"application/wasm");setStatus("Saved to Files / Documents / "+fileName);}
    catch(error){setStatus(error instanceof Error?error.message:"Could not save the binary.");}
  };
  const saveWatModule=async()=>{
    try{
      if(!window.WebOSWASM)throw new Error("WASM package runtime is unavailable.");
      let id=(fileName.replace(/\\.wat$/i,"").replace(/\\.wasm$/i,"")||"wat-module").toLowerCase().replace(/[^a-z0-9._-]/g,"-").slice(0,64);
      if(id.length<2)id="wat-"+id;
      await window.WebOSWASM.saveModule({id,name:fileName||"WAT Module",kind:"wat",source:watSource,description:"Saved from WASM Lab"});
      setStatus("Saved WAT module: "+id);await refresh();
    }catch(error){setStatus(error instanceof Error?error.message:"Could not save WAT module.");}
  };
  const launchApp=(id:string)=>{window.WebOSAppRegistry?.launch(id);};
  return <section className="webos-wasm-lab">
    <header className="wl-header"><div><strong>WASM Lab</strong><small>WebAssembly inspector and module workspace</small></div><button type="button" onClick={()=>void refresh()}>Refresh library</button></header>
    <div className="wl-import">
      <label className="wl-file">Open .wasm / .wat<input type="file" accept=".wasm,.wat,application/wasm,text/plain" onChange={event=>void importFile(event.target.files?.[0])}/></label>
      <span>{fileName||"No file selected"}</span>
      <button type="button" disabled={!binary} onClick={()=>binary&&downloadBinary(fileName.endsWith(".wasm")?fileName:fileName.replace(/\.wat$/i,".wasm"),binary)}>Export binary</button>
      <button type="button" disabled={!binary} onClick={()=>void saveToFiles()}>Save to Files</button>
    </div>
    <div className="wl-editor"><div className="wl-editor-head"><strong>WAT source</strong><button type="button" disabled={busy} onClick={()=>void compileWat()}>{busy?"Compiling…":"Compile WAT"}</button><button type="button" onClick={()=>void saveWatModule()}>Save module</button></div><textarea value={watSource} onChange={event=>setWatSource(event.target.value)} spellCheck={false} aria-label="WebAssembly text format source"/></div>
    <div className="wl-status" role="status">{status}</div>
    <div className="wl-inspect">
      <section><h3>Imports ({imports.length})</h3>{imports.length?imports.map((item,i)=><div className="wl-row" key={i}><code>{item.module}.{item.name}</code><span>{item.kind}</span></div>):<p>No imports required, or no binary inspected.</p>}</section>
      <section><h3>Exports ({exports.length})</h3>{exports.length?exports.map((item,i)=><div className="wl-row" key={i}><code>{item.name}</code><span>{item.kind}</span></div>):<p>No exports found yet.</p>}</section>
    </div>
    <div className="wl-libraries">
      <section><h3>Saved modules ({modules.length})</h3>{modules.length?modules.map(item=><button className="wl-library-row" key={item.id} type="button" onClick={()=>{if(item.source)setWatSource(item.source);setFileName(item.name);setStatus("Loaded saved module "+item.id);}}><span>{item.name}</span><small>{item.kind||"source"} · {item.id}</small></button>):<p>No saved modules yet.</p>}</section>
      <section><h3>Installed apps ({apps.length})</h3>{apps.length?apps.map(item=><button className="wl-library-row" key={item.id} type="button" onClick={()=>launchApp(item.id)}><span>{item.icon||"🧩"} {item.name||item.id}</span><small>{item.runtimeType||"app"} · Launch</small></button>):<p>No installed packages yet.</p>}</section>
    </div>
  </section>;
}
