/* WebOS Platform Compatibility Layer — capability-first adapters for Chromium, Firefox and Safari/WebKit. */
(() => {
"use strict";
const n=navigator,ua=n.userAgent||"",brands=n.userAgentData?.brands||[],brand=brands.map(x=>x.brand).join(" ");
const ios=/iPhone|iPad|iPod/i.test(ua)||(n.platform==="MacIntel"&&n.maxTouchPoints>1);
const os=/CrOS/i.test(ua)?"ChromeOS":/Windows/i.test(ua)?"Windows":ios?"iOS/iPadOS":/Android/i.test(ua)?"Android":/Macintosh|Mac OS X/i.test(ua)?"macOS":/Linux/i.test(ua)?"Linux":"Unknown";
const ff=/Firefox|FxiOS/i.test(ua),edge=/Edg\//i.test(ua),opera=/OPR\//i.test(ua),chromium=/Chrome|Chromium|CriOS/i.test(ua)||/Chrom(e|ium)/i.test(brand);
const safari=/Safari/i.test(ua)&&!chromium&&!edge&&!opera&&!ff;
const browser=edge?"Microsoft Edge":opera?"Opera":ff?"Firefox":safari?"Safari":chromium?"Chromium browser":"Other browser";
const engine=ff?"Gecko":chromium?"Blink":safari?"WebKit":"Unknown",secure=window.isSecureContext===true;
const cap=(ok,note="")=>({available:!!ok,status:ok?"available":"fallback",note});
function environment(){return{os,browser,engine,secureContext:secure,installed:matchMedia?.("(display-mode: standalone)")?.matches||n.standalone===true};}
function capabilities(){return{
serviceWorker:cap("serviceWorker"in n),indexedDB:cap(!!indexedDB),filePicker:cap(!!document.createElement("input")),nativeFilePicker:cap(!!window.showOpenFilePicker,"Standard input fallback is always available."),
directoryPicker:cap(!!window.showDirectoryPicker||"webkitdirectory"in document.createElement("input"),"Directory selection varies; retain the existing Explorer workflow."),
fileHandlers:cap(chromium&&!ios,"Native Open with is primarily Chromium desktop/ChromeOS; other platforms use import fallback."),
protocolHandlers:cap(chromium&&!ios,"Registration depends on browser installation support."),
share:cap(typeof n.share==="function","Falls back to clipboard copy."),shareTarget:cap(chromium&&["ChromeOS","Android","Windows"].includes(os),"Manifest share reception is not universal."),
clipboardWrite:cap(!!n.clipboard?.writeText||!!document.queryCommandSupported?.("copy")),clipboardRead:cap(!!n.clipboard?.readText,"Requires HTTPS, permission and usually a user gesture."),
notifications:cap("Notification"in window&&secure),push:cap("PushManager"in window&&"serviceWorker"in n&&secure),
backgroundSync:cap(!!(window.ServiceWorkerRegistration&&"sync"in ServiceWorkerRegistration.prototype),"Use foreground sync fallback."),
persistentStorage:cap(!!n.storage?.persist,"IndexedDB still works; storage may be evicted if persistence is unavailable."),
storageEstimate:cap(!!n.storage?.estimate),battery:cap(typeof n.getBattery==="function","Battery API is not available in every browser."),
networkInformation:cap(!!(n.connection||n.mozConnection||n.webkitConnection),"Network details are optional and browser-dependent."),
wakeLock:cap(!!n.wakeLock?.request),webGPU:cap(!!n.gpu),webUSB:cap(!!n.usb),webSerial:cap(!!n.serial),webHID:cap(!!n.hid),webBluetooth:cap(!!n.bluetooth),
mediaDevices:cap(!!n.mediaDevices?.getUserMedia),fileSystemAccess:cap(!!(window.showOpenFilePicker&&window.showSaveFilePicker),"Falls back to file inputs and downloads.")
};}
function report(){return{environment:environment(),capabilities:capabilities()};}
function pickFiles(opts={}){if(window.showOpenFilePicker)return window.showOpenFilePicker({multiple:opts.multiple!==false,types:opts.types}).then(h=>Promise.all(h.map(x=>x.getFile())));return new Promise(resolve=>{const i=document.createElement("input");i.type="file";i.multiple=opts.multiple!==false;if(opts.accept)i.accept=opts.accept;i.hidden=true;document.body.append(i);i.addEventListener("change",()=>{const f=Array.from(i.files||[]);i.remove();resolve(f);},{once:true});i.addEventListener("cancel",()=>{i.remove();resolve([]);},{once:true});i.click();});}
function pickDirectory(){if(window.showDirectoryPicker)return window.showDirectoryPicker();return new Promise((resolve,reject)=>{const i=document.createElement("input");i.type="file";i.multiple=true;if(!("webkitdirectory"in i)){reject(new Error("Folder selection is unavailable in this browser; import individual files instead."));return;}i.webkitdirectory=true;i.hidden=true;document.body.append(i);i.addEventListener("change",()=>{const f=Array.from(i.files||[]);i.remove();resolve(f);},{once:true});i.click();});}
async function saveFile(name,data,mime="application/octet-stream"){const blob=data instanceof Blob?data:new Blob([data],{type:mime});if(window.showSaveFilePicker){const h=await window.showSaveFilePicker({suggestedName:name});const w=await h.createWritable();await w.write(blob);await w.close();return{saved:true,method:"file-system-access"};}const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;a.hidden=true;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);return{saved:true,method:"download"};}
async function writeClipboard(value){const text=String(value);if(n.clipboard?.writeText&&secure){await n.clipboard.writeText(text);return true;}const el=document.createElement("textarea");el.value=text;el.readOnly=true;Object.assign(el.style,{position:"fixed",opacity:"0",left:"-9999px"});document.body.append(el);el.select();let ok=false;try{ok=document.execCommand("copy");}finally{el.remove();}if(!ok)throw Error("Clipboard unavailable; copy the selected text manually.");return true;}
async function readClipboard(){if(!n.clipboard?.readText||!secure)throw Error("Clipboard reading is unavailable or requires permission.");return n.clipboard.readText();}
async function share(data={}){const p={};["title","text","url"].forEach(k=>{if(data[k])p[k]=String(data[k]);});if(n.share){await n.share(p);return{shared:true,method:"native"};}await writeClipboard([p.title,p.text,p.url].filter(Boolean).join("\n"));return{shared:false,copied:true,method:"clipboard-fallback"};}
async function notify(title,options={}){if(!("Notification"in window)||!secure){dispatchEvent(new CustomEvent("webos:notification-fallback",{detail:{title,options}}));return{shown:false,fallback:true};}let permission=Notification.permission;if(permission==="default")permission=await Notification.requestPermission();if(permission!=="granted")return{shown:false,denied:true};if("serviceWorker"in n){try{const r=await n.serviceWorker.ready;await r.showNotification(title,options);return{shown:true,method:"service-worker"};}catch(_){}}new Notification(title,options);return{shown:true,method:"notification"};}
async function estimateStorage(){if(!n.storage?.estimate)return{supported:false,usage:null,quota:null,usagePercent:null};const e=await n.storage.estimate();return{supported:true,usage:e.usage??null,quota:e.quota??null,usagePercent:e.quota?Math.round((e.usage||0)/e.quota*1000)/10:null};}
async function persistStorage(){if(!n.storage?.persist)return{supported:false,persisted:false};try{return{supported:true,persisted:await n.storage.persist()};}catch(e){return{supported:true,persisted:false,error:e.message};}}
async function requestWakeLock(){if(!n.wakeLock?.request)throw Error("Screen Wake Lock is unavailable.");return n.wakeLock.request("screen");}
window.WebOSPlatform=Object.freeze({getEnvironment:environment,getCapabilities:capabilities,getReport:report,pickFiles,pickDirectory,saveFile,writeClipboard,readClipboard,share,notify,estimateStorage,persistStorage,requestWakeLock});
})();