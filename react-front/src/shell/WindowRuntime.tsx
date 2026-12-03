import {useEffect} from "react";
declare global{interface Window{focusWindow?:(win:HTMLElement)=>void;setWindowMaximized?:(win:HTMLElement,maximize:boolean)=>void}}
export function WindowRuntime(){
 useEffect(()=>{
  const workspace=document.getElementById("window-workspace");
  if(!workspace)return;
  const focus=(win:HTMLElement)=>window.focusWindow?.(win);
  const onPointerDown=(event:PointerEvent)=>{
   const target=event.target as HTMLElement|null;
   const win=target?.closest<HTMLElement>(".window-shell");
   if(win&&!target?.closest(".window-controls"))focus(win);
  };
  const onClick=(event:MouseEvent)=>{
   const target=event.target as HTMLElement|null;
   const button=target?.closest<HTMLButtonElement>(".win-btn");
   if(!button)return;
   const win=button.closest<HTMLElement>(".window-shell");
   if(!win)return;
   event.preventDefault();event.stopPropagation();
   if(button.classList.contains("close")){
    if(win.classList.contains("is-closing"))return;
    win.dispatchEvent(new CustomEvent("webos:window-close"));
    win.classList.add("is-closing");
    window.dispatchEvent(new CustomEvent("webos:windows-changed"));
    window.setTimeout(()=>{
     win.remove();
     document.body.classList.toggle("webos-maximized-open",!!document.querySelector("#window-workspace > .window-shell.is-maximized:not(.is-minimized):not(.is-closing)"));
     const remaining=Array.from(document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell")).filter(item=>!item.classList.contains("is-minimized")&&!item.classList.contains("is-closing")).sort((a,b)=>(Number.parseInt(b.style.zIndex||"0",10)||0)-(Number.parseInt(a.style.zIndex||"0",10)||0));
     if(remaining.length)focus(remaining[0]);else if(document.body.dataset.webosMode==="mobile")delete document.body.dataset.appOpen;
     window.dispatchEvent(new CustomEvent("webos:windows-changed"));
    },190);
   }else if(button.classList.contains("minimize")){
    win.classList.add("is-minimized");win.classList.remove("is-mobile-active");win.inert=true;win.setAttribute("aria-hidden","true");
    document.body.classList.toggle("webos-maximized-open",!!document.querySelector("#window-workspace > .window-shell.is-maximized:not(.is-minimized):not(.is-closing)"));
    const remaining=Array.from(document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell")).filter(item=>item!==win&&!item.classList.contains("is-minimized")&&!item.classList.contains("is-closing")).sort((a,b)=>(Number.parseInt(b.style.zIndex||"0",10)||0)-(Number.parseInt(a.style.zIndex||"0",10)||0));
    if(remaining.length)focus(remaining[0]);else if(document.body.dataset.webosMode==="mobile")delete document.body.dataset.appOpen;
    window.dispatchEvent(new CustomEvent("webos:windows-changed"));
   }else if(button.classList.contains("maximize")){
    window.setWindowMaximized?.(win,!win.classList.contains("is-maximized"));focus(win);
    window.dispatchEvent(new CustomEvent("webos:windows-changed"));
   }
  };
  const onDoubleClick=(event:MouseEvent)=>{
   const target=event.target as HTMLElement|null;
   const titlebar=target?.closest<HTMLElement>(".window-titlebar");
   if(!titlebar||target?.closest(".window-controls,button,input,select,textarea,a"))return;
   const win=titlebar.closest<HTMLElement>(".window-shell");
   if(!win)return;
   window.setWindowMaximized?.(win,!win.classList.contains("is-maximized"));focus(win);
   window.dispatchEvent(new CustomEvent("webos:windows-changed"));
  };
  workspace.addEventListener("pointerdown",onPointerDown);
  workspace.addEventListener("click",onClick);
  workspace.addEventListener("dblclick",onDoubleClick);
  return()=>{workspace.removeEventListener("pointerdown",onPointerDown);workspace.removeEventListener("click",onClick);workspace.removeEventListener("dblclick",onDoubleClick);};
 },[]);
 return null;
}
