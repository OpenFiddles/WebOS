import {useCallback,useEffect,useState} from "react";
type WindowEntry={id:string;title:string;minimized:boolean;active:boolean;z:number;workspace:string};
declare global{interface Window{focusWindow?:(win:HTMLElement)=>void}}
function readWindows():WindowEntry[]{
 const active=window.WebOSWorkspaces?.activeId?.()||"workspace-1";\n const nodes=Array.from(document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell")).filter(node=>!node.classList.contains("is-closing")&&!node.hidden&&(node.dataset.workspaceId||"workspace-1")===active);
 const top=Math.max(0,...nodes.filter(node=>!node.classList.contains("is-minimized")).map(node=>Number.parseInt(node.style.zIndex||"0",10)||0));
 return nodes.map(node=>({id:node.id,title:node.querySelector(".window-title-text")?.textContent?.trim()||"Application",minimized:node.classList.contains("is-minimized"),active:!node.classList.contains("is-minimized")&&(Number.parseInt(node.style.zIndex||"0",10)||0)===top,z:Number.parseInt(node.style.zIndex||"0",10)||0,workspace:node.dataset.workspaceId||"workspace-1"})).sort((a,b)=>a.z-b.z);
}
export function WindowTaskbar(){
 const[windows,setWindows]=useState<WindowEntry[]>([]);
 const refresh=useCallback(()=>setWindows(readWindows()),[]);
 useEffect(()=>{
  const workspace=document.getElementById("window-workspace");
  if(!workspace)return;
  const observer=new MutationObserver(refresh);
  observer.observe(workspace,{subtree:true,childList:true,attributes:true,attributeFilter:["class","style","aria-hidden","inert"]});
  window.addEventListener("webos:windows-changed",refresh);
  refresh();
  return()=>{observer.disconnect();window.removeEventListener("webos:windows-changed",refresh);};
 },[refresh]);
 const activate=(id:string)=>{
  const win=document.getElementById(id);
  if(!win)return;
  const entry=windows.find(item=>item.id===id);
  if(entry?.active && !entry.minimized && !win.classList.contains("is-closing")) {
    const dock=document.getElementById("dock"),from=win.getBoundingClientRect(),to=dock?.getBoundingClientRect();
    if(to){win.style.setProperty("--webos-minimize-x",`${to.left+to.width/2-(from.left+from.width/2)}px`);win.style.setProperty("--webos-minimize-y",`${to.top+to.height/2-(from.top+from.height/2)}px`);}
    else{win.style.setProperty("--webos-minimize-x","0px");win.style.setProperty("--webos-minimize-y","36px");}
    win.classList.add("is-minimized");
    win.inert=true;
    win.setAttribute("aria-hidden","true");
    document.body.classList.toggle("webos-maximized-open",!!document.querySelector("#window-workspace > .window-shell.is-maximized:not(.is-minimized):not(.is-closing)"));
    const remaining=Array.from(document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell"))
      .filter(item=>item!==win&&!item.classList.contains("is-minimized")&&!item.classList.contains("is-closing"))
      .sort((a,b)=>(Number.parseInt(b.style.zIndex||"0",10)||0)-(Number.parseInt(a.style.zIndex||"0",10)||0));
    if(remaining.length)window.focusWindow?.(remaining[0]);
    window.dispatchEvent(new CustomEvent("webos:windows-changed"));
    return;
  }
  win.classList.remove("is-minimized","is-closing");
  win.inert=false;
  win.removeAttribute("inert");
  win.setAttribute("aria-hidden","false");
  win.style.removeProperty("pointer-events");
  window.focusWindow?.(win);
  window.dispatchEvent(new CustomEvent("webos:windows-changed"));
 };
 if(!windows.length)return <span className="taskbar-empty-state" aria-hidden="true">Workspace</span>;
 return <>{windows.map(item=><button key={item.id} type="button" className={"TaskButton react-task-button"+(item.active?" active":"")+(item.minimized?" minimized":"")} data-window-id={item.id} data-workspace-id={item.workspace} aria-label={(item.minimized?"Restore ":"Focus ")+item.title} aria-pressed={item.active} title={item.title} onClick={()=>activate(item.id)}><span className="react-task-indicator"/><span className="react-task-title">{item.title}</span></button>)}</>;
}
