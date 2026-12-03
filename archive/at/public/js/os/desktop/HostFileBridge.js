/* Host OS file-open, drag/drop and folder import bridge for WebOS. */
(() => {
  "use strict";
  const fsReady = () => window.WebOSFileSystem && typeof window.WebOSFileSystem.putBinary === "function";
  const safeName = name => { const value = Array.from(String(name || "Imported file"), ch => ch === "/" || ch === "\\" || ch.charCodeAt(0) < 32 ? "_" : ch).join(""); return (value === "." || value === ".." ? "file" : value).slice(0,180) || "Imported file"; };
  const status = message => {
    let node = document.getElementById("webos-host-import-status");
    if (!node) { node = document.createElement("div"); node.id = "webos-host-import-status"; node.setAttribute("role","status"); Object.assign(node.style,{position:"fixed",right:"18px",bottom:"92px",zIndex:"99999",padding:"10px 14px",borderRadius:"12px",background:"rgba(12,20,32,.92)",color:"#fff",font:"13px system-ui",boxShadow:"0 8px 28px #0006",maxWidth:"min(360px,90vw)"}); document.body.append(node); }
    node.textContent = message; node.hidden = false;
    clearTimeout(node._hideTimer); node._hideTimer = setTimeout(()=>{node.hidden=true;},5000);
  };
  async function importFiles(files, options={}) {
    if (!fsReady()) throw new Error("WebOS filesystem is still starting. Try again in a moment.");
    const list = Array.from(files || []); let imported=0, failed=[];
    for (const file of list) {
      try {
        const relative = file.webkitRelativePath || file.name || "Imported file";
        const segments = relative.split("/").filter(Boolean).map(safeName);
        if (!segments.length) continue;
        const folder = options.destination || "/Downloads";
        const path = window.WebOSFileSystem.normalize(folder + "/" + segments.join("/"));
        if (file.type.startsWith("text/") || ["application/json","application/xml","application/javascript"].includes(file.type)) await window.WebOSFileSystem.putText(path, await file.text());
        else await window.WebOSFileSystem.putBinary(path, file, file.type || "application/octet-stream");
        imported++;
      } catch(error) { failed.push((file.name||"file")+": "+error.message); }
    }
    status(imported+" file(s) imported to /Downloads"+(failed.length?"; "+failed.length+" failed.":"." ));
    if (failed.length) console.warn("WebOS host import failures:",failed);
    window.dispatchEvent(new CustomEvent("webos:files-imported",{detail:{imported,failed}}));
    return {imported,failed};
  }
  window.WebOSHostImport = Object.freeze({importFiles});
  window.addEventListener("message", event => {
    if (event.source !== window.parent || event.data?.type !== "WEBOS_HOST_FILES") return;
    importFiles(event.data.files).catch(error=>status(error.message));
  });
  let dragDepth=0,overlay;
  const show=()=>{if(!overlay){overlay=document.createElement("div");overlay.textContent="Drop files or folders into WebOS";Object.assign(overlay.style,{position:"fixed",inset:"12px",zIndex:"999999",display:"grid",placeItems:"center",border:"3px dashed #ffb26e",borderRadius:"24px",background:"#101722dd",color:"#fff",font:"600 22px system-ui",pointerEvents:"none"});document.body.append(overlay);}};
  const hide=()=>{dragDepth=0;overlay?.remove();overlay=null;};
  window.addEventListener("dragenter",e=>{if(e.dataTransfer?.types?.includes("Files")){e.preventDefault();dragDepth++;show();}});
  window.addEventListener("dragover",e=>{if(e.dataTransfer?.types?.includes("Files"))e.preventDefault();});
  window.addEventListener("dragleave",e=>{if(e.dataTransfer?.types?.includes("Files")){dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)hide();}});
  window.addEventListener("drop",async e=>{if(!e.dataTransfer?.files?.length)return;e.preventDefault();hide();await importFiles(e.dataTransfer.files).catch(err=>status(err.message));});
})();