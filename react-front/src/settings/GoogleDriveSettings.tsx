import { useCallback, useEffect, useState } from "react";
import "./GoogleDriveSettings.css";

type DriveFile = { id:string; name:string; mimeType?:string; size?:string; modifiedTime?:string; webViewLink?:string };
type CloudBridge = { ready?:Promise<unknown>; getStatus?:()=>{user?:{id?:string;email?:string;is_anonymous?:boolean}}; getAccessToken?:()=>Promise<string|null> };
const cloud=()=> (window as unknown as {WebOSCloud?:CloudBridge}).WebOSCloud;
async function sessionToken(){
 const api=cloud();
 if(api?.ready) await api.ready;
 if(!api?.getStatus?.().user || api.getStatus?.().user?.is_anonymous) throw new Error("Sign in to a registered SparkOS account to connect Google Drive.");
 const token=await api.getAccessToken?.();
 if(!token) throw new Error("Your SparkOS session expired. Sign in again.");
 return token;
}
async function request(path:string,init:RequestInit={}){
 const token=await sessionToken();
 const response=await fetch("/api/google-drive/"+path,{...init,headers:{Authorization:"Bearer "+token,...(init.headers||{})},cache:"no-store"});
 const data=await response.json().catch(()=>({}));
 if(!response.ok) throw new Error(data.message||({SIGN_IN_REQUIRED:"Sign in to SparkOS first.",DRIVE_NOT_CONNECTED:"Google Drive is not connected.",GOOGLE_REAUTH_REQUIRED:"Reconnect your Google account."} as Record<string,string>)[data.error]||"Google Drive request failed (HTTP "+response.status+").");
 return data;
}
export function GoogleDriveSettings(){
 const [connected,setConnected]=useState(false),[account,setAccount]=useState(""),[connectionStatus,setConnectionStatus]=useState("loading"),[files,setFiles]=useState<DriveFile[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState("Checking Google Drive…");
 const refresh=useCallback(async()=>{
  setConnectionStatus("loading");
  try{
   const status=await request("status");
   setConnected(!!status.connected);setAccount(status.account||"");setConnectionStatus(status.status||"connected");
   if(status.connected){const result=await request("files?pageSize=50");setFiles(Array.isArray(result.files)?result.files:[]);setAccount(result.account||status.account||"");}
   else setFiles([]);
   setMessage(status.connected?"Google Drive is connected.":"Connect a Google account to use Drive files in SparkOS.");
  }catch(error){setConnected(false);setFiles([]);setConnectionStatus("unavailable");setMessage(error instanceof Error?error.message:"Could not check Google Drive.");}
 },[]);
 useEffect(()=>{let active=true;const start=async()=>{const api=cloud();try{if(api?.ready)await api.ready;}catch{}if(active)await refresh();};void start();const onCloud=()=>void refresh();window.addEventListener("webos:cloud-state",onCloud);return()=>{active=false;window.removeEventListener("webos:cloud-state",onCloud);};},[refresh]);
 const run=async(label:string,fn:()=>Promise<void>)=>{setBusy(true);setMessage(label+"…");try{await fn();}catch(error){setMessage(error instanceof Error?error.message:"Google Drive operation failed.");}finally{setBusy(false);}};
 const connect=()=>void run("Opening Google authorization",async()=>{const result=await request("connect");if(!result.authorizationUrl)throw new Error("Google did not return an authorization URL.");window.location.assign(result.authorizationUrl);});

 const pickFiles=()=>void run("Opening Google Picker",async()=>{
  if(!("BroadcastChannel" in window))throw new Error("This browser does not support the secure Google Picker connection.");
  const channelId=crypto.randomUUID();
  const channel=new BroadcastChannel("sparkos-google-picker-"+channelId);
  let popup:Window|null=null;
  try{
   const result=await new Promise<void>((resolve,reject)=>{
    let initialized=false,settled=false;
    const finish=(error?:Error)=>{if(settled)return;settled=true;clearTimeout(timeout);channel.close();if(error){popup?.close();reject(error);}else resolve();};
    const timeout=window.setTimeout(()=>finish(new Error("Google Picker did not finish. Check that the popup was allowed and try again.")),120000);
    channel.onmessage=event=>{
     const message=event.data||{};
     if(message.type==="ready"&&!initialized){
      initialized=true;
      void request("picker-config").then(config=>{
       if(settled)return;
       channel.postMessage({type:"config",config});
      }).catch(error=>finish(error instanceof Error?error:new Error("Could not prepare Google Picker.")));
     }else if(message.type==="selected"){
      const selected=Array.isArray(message.docs)?message.docs:[];
      void refresh().then(()=>setMessage(selected.length?"Selected "+selected.length+" file(s) from Google Drive.":"Drive selection complete."));
      finish();
     }else if(message.type==="cancel"){setMessage("File selection cancelled.");finish();}
     else if(message.type==="error"){finish(new Error(typeof message.message==="string"?message.message:"Google Picker failed."));}
    };
    popup=window.open("/google-picker.html#"+channelId,"sparkos-google-picker","popup=yes,width=980,height=720");
    if(!popup)finish(new Error("Allow popups for SparkOS, then choose from Drive again."));
   });
   await result;
  }finally{channel.close();}
 });

 const disconnect=()=>{if(!confirm("Disconnect Google Drive from this SparkOS account?"))return;void run("Disconnecting Google Drive",async()=>{await request("disconnect",{method:"POST"});setConnected(false);setAccount("");setFiles([]);setConnectionStatus("disconnected");setMessage("Google Drive disconnected.");});};
 const upload=(file?:File)=>{if(!file)return;void run("Uploading "+file.name,async()=>{if(file.size>3*1024*1024)throw new Error("Choose a file smaller than 3 MB for this first version.");const dataUrl=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("Could not read that file."));reader.readAsDataURL(file);});const base64=dataUrl.split(",")[1]||"";await request("upload",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:file.name,mimeType:file.type||"application/octet-stream",contentBase64:base64})});await refresh();setMessage("Uploaded "+file.name+" to Google Drive.");});};
 const download=async(file:DriveFile)=>{await run("Downloading "+file.name,async()=>{const token=await sessionToken();const response=await fetch("/api/google-drive/download?fileId="+encodeURIComponent(file.id),{headers:{Authorization:"Bearer "+token},cache:"no-store"});if(!response.ok)throw new Error("Could not download "+file.name+".");const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=file.name;a.click();URL.revokeObjectURL(url);setMessage("Downloaded "+file.name+".");});};
 return <div className="gds-root">
  <section className="gds-card">
   <div className="gds-heading"><div><span className="gds-eyebrow">CLOUD STORAGE</span><h2>Google Drive</h2><p></p></div><span className={"gds-state "+(connected?"is-connected":"")}>{connected?"Connected":connectionStatus==="loading"?"Checking…":"Not connected"}</span></div>
   {connected?<><div className="gds-account"><span className="gds-google-mark">G</span><div><strong>{account||"Google account"}</strong><small>Connected to this SparkOS account</small></div></div><div className="gds-actions"><button disabled={busy} onClick={()=>void refresh()}>Refresh files</button><button disabled={busy} onClick={pickFiles}>Choose from Drive</button><label className="gds-button">Upload file<input type="file" hidden disabled={busy} onChange={e=>{upload(e.target.files?.[0]);e.currentTarget.value="";}}/></label><button className="gds-danger" disabled={busy} onClick={disconnect}>Disconnect</button></div></>:<div className="gds-connect"><p></p><button disabled={busy||connectionStatus==="loading"} onClick={connect}>Connect Google Drive</button></div>}
  </section>
  {connected&&<section className="gds-card"><div className="gds-list-head"><div><h3>Available files</h3><p></p></div><span>{files.length}</span></div>{files.length?<div className="gds-files">{files.map(file=><div className="gds-file" key={file.id}><span className="gds-file-icon">▤</span><div className="gds-file-name"><strong>{file.name}</strong><small>{file.mimeType||"File"}{file.size?" · "+(Number(file.size)/1024).toFixed(1)+" KB":""}</small></div><button disabled={busy} onClick={()=>void download(file)}>Download</button>{file.webViewLink&&<a href={file.webViewLink} target="_blank" rel="noreferrer">Open</a>}</div>)}</div>:<div className="gds-empty"><strong>No app-accessible files yet</strong><span></span></div>}</section>}
  <p className="gds-message" role="status" aria-live="polite">{message}</p>
 </div>;
}
