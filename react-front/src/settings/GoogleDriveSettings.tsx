import { useCallback, useEffect, useState } from "react";
import "./GoogleDriveSettings.css";

type DriveFile = { id:string; name:string; mimeType?:string; size?:string; modifiedTime?:string; webViewLink?:string };
type CloudBridge = { ready?:Promise<unknown>; getStatus?:()=>{user?:{id?:string;email?:string;is_anonymous?:boolean}}; getAccessToken?:()=>Promise<string|null> };
declare global { interface Window { gapi?:any; google?:any; } }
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
  const config=await request("picker-config");
  await new Promise<void>((resolve,reject)=>{
   if(window.gapi?.load){window.gapi.load("picker",{callback:resolve,onerror:()=>reject(new Error("Google Picker could not load.")),timeout:10000,ontimeout:()=>reject(new Error("Google Picker timed out."))});return;}
   const existing=document.querySelector<HTMLScriptElement>('script[data-sparkos-google-api]');
   const script=existing||document.createElement("script");
   script.src="https://apis.google.com/js/api.js";script.async=true;script.defer=true;script.dataset.sparkosGoogleApi="true";
   script.onload=()=>window.gapi?.load("picker",{callback:resolve,onerror:()=>reject(new Error("Google Picker could not load.")),timeout:10000,ontimeout:()=>reject(new Error("Google Picker timed out."))});
   script.onerror=()=>reject(new Error("Could not load Google's Picker library."));
   if(!existing)document.head.appendChild(script);
  });
  const picker=window.google?.picker;
  if(!picker)throw new Error("Google Picker library is unavailable.");
  const view=new picker.DocsView(picker.ViewId.DOCS);
  view.setIncludeFolders(true);
  view.setSelectFolderEnabled(false);
  const dialog=new picker.PickerBuilder()
   .addView(view)
   .setOAuthToken(config.accessToken)
   .setDeveloperKey(config.apiKey)
   .setAppId(config.appId)
   .setCallback((data:any)=>{
    if(data.action===picker.Action.PICKED){
     const selected=(data.docs||[]).map((doc:any)=>doc.name).filter(Boolean);
     void refresh().then(()=>setMessage(selected.length?"Added "+selected.length+" selected file(s) to SparkOS access.":"Drive selection complete."));
    } else if(data.action===picker.Action.CANCEL){setMessage("File selection cancelled.");}
   })
   .build();
  dialog.setVisible(true);
  setMessage("Choose files in Google Picker.");
 });
\n const disconnect=()=>{if(!confirm("Disconnect Google Drive from this SparkOS account?"))return;void run("Disconnecting Google Drive",async()=>{await request("disconnect",{method:"POST"});setConnected(false);setAccount("");setFiles([]);setConnectionStatus("disconnected");setMessage("Google Drive disconnected.");});};
 const upload=(file?:File)=>{if(!file)return;void run("Uploading "+file.name,async()=>{if(file.size>3*1024*1024)throw new Error("Choose a file smaller than 3 MB for this first version.");const dataUrl=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||""));reader.onerror=()=>reject(new Error("Could not read that file."));reader.readAsDataURL(file);});const base64=dataUrl.split(",")[1]||"";await request("upload",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:file.name,mimeType:file.type||"application/octet-stream",contentBase64:base64})});await refresh();setMessage("Uploaded "+file.name+" to Google Drive.");});};
 const download=async(file:DriveFile)=>{await run("Downloading "+file.name,async()=>{const token=await sessionToken();const response=await fetch("/api/google-drive/download?fileId="+encodeURIComponent(file.id),{headers:{Authorization:"Bearer "+token},cache:"no-store"});if(!response.ok)throw new Error("Could not download "+file.name+".");const blob=await response.blob();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=file.name;a.click();URL.revokeObjectURL(url);setMessage("Downloaded "+file.name+".");});};
 return <div className="gds-root">
  <section className="gds-card">
   <div className="gds-heading"><div><span className="gds-eyebrow">CLOUD STORAGE</span><h2>Google Drive</h2><p>Connect Drive to bring selected files into your SparkOS workspace.</p></div><span className={"gds-state "+(connected?"is-connected":"")}>{connected?"Connected":connectionStatus==="loading"?"Checking…":"Not connected"}</span></div>
   {connected?<><div className="gds-account"><span className="gds-google-mark">G</span><div><strong>{account||"Google account"}</strong><small>Connected to this SparkOS account</small></div></div><div className="gds-actions"><button disabled={busy} onClick={()=>void refresh()}>Refresh files</button><button disabled={busy} onClick={pickFiles}>Choose from Drive</button><label className="gds-button">Upload file<input type="file" hidden disabled={busy} onChange={e=>{upload(e.target.files?.[0]);e.currentTarget.value="";}}/></label><button className="gds-danger" disabled={busy} onClick={disconnect}>Disconnect</button></div></>:<div className="gds-connect"><p>Google authorization opens in a secure browser page. SparkOS stores the refresh credential encrypted on the server; it is never placed in browser storage.</p><button disabled={busy||connectionStatus==="loading"} onClick={connect}>Connect Google Drive</button></div>}
  </section>
  {connected&&<section className="gds-card"><div className="gds-list-head"><div><h3>Available files</h3><p>Files created by SparkOS or selected through Google Picker.</p></div><span>{files.length}</span></div>{files.length?<div className="gds-files">{files.map(file=><div className="gds-file" key={file.id}><span className="gds-file-icon">▤</span><div className="gds-file-name"><strong>{file.name}</strong><small>{file.mimeType||"File"}{file.size?" · "+(Number(file.size)/1024).toFixed(1)+" KB":""}</small></div><button disabled={busy} onClick={()=>void download(file)}>Download</button>{file.webViewLink&&<a href={file.webViewLink} target="_blank" rel="noreferrer">Open</a>}</div>)}</div>:<div className="gds-empty"><strong>No app-accessible files yet</strong><span>Upload a file above to get started. Selecting existing Drive files will be added with Google Picker.</span></div>}</section>}
  <p className="gds-message" role="status" aria-live="polite">{message}</p>
 </div>;
}
