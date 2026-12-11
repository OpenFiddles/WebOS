import {useEffect} from "react";
declare global{interface Window{focusWindow?:(win:HTMLElement)=>void;setWindowMaximized?:(win:HTMLElement,maximize:boolean)=>void}}
export function WindowRuntime(){
 useEffect(()=>{
  const workspace=document.getElementById("window-workspace");
  if(!workspace)return;
  const focus=(win:HTMLElement)=>window.focusWindow?.(win);
  let cleanupGesture:(()=>void)|null=null;
  const finishGesture=()=>{cleanupGesture?.();cleanupGesture=null;};
  const onGestureStart=(event:PointerEvent)=>{
   const target=event.target as HTMLElement|null;
   const win=target?.closest<HTMLElement>(".window-shell");
   if(!win||event.button!==0||event.isPrimary===false)return;
   const mobile=document.body.dataset.webosMode==="mobile";
   const grip=target?.closest<HTMLElement>(".mobile-window-resize-grip");
   const handle=target?.closest<HTMLElement>(".resize-handle");
   const titlebar=target?.closest<HTMLElement>(".window-titlebar");
   const isMobileResize=mobile&&!!grip;
   const isResize=!!handle||isMobileResize;
   const isDrag=!mobile&&!isResize&&!!titlebar&&!target?.closest(".window-controls,button,input,select,textarea,a");
   if(!isResize&&!isDrag)return;
   if(win.classList.contains("is-maximized")&&!isMobileResize)return;
   const bounds=workspace.getBoundingClientRect(),rect=win.getBoundingClientRect(),pointerId=event.pointerId;
   event.preventDefault();if(isResize)event.stopPropagation();
   const captureTarget=(isMobileResize?grip:handle||titlebar)!;
   try{captureTarget.setPointerCapture(pointerId);}catch{}
   const clamp=(v:number,min:number,max:number)=>Math.min(Math.max(v,min),Math.max(min,max));
   let move:(e:PointerEvent)=>void;
   if(isDrag){
    const offsetX=event.clientX-rect.left,offsetY=event.clientY-rect.top;
    move=e=>{
     if(e.pointerId!==pointerId||!win.isConnected||win.classList.contains("is-maximized"))return;
     const current=workspace.getBoundingClientRect(),width=Math.min(win.getBoundingClientRect().width,Math.max(1,current.width-16)),height=Math.min(win.getBoundingClientRect().height,Math.max(1,current.height-16));
     win.style.left=clamp(e.clientX-current.left-offsetX,8,current.width-width-8)+"px";
     win.style.top=clamp(e.clientY-current.top-offsetY,8,current.height-height-8)+"px";
    };
   }else if(isMobileResize){
    const startY=event.clientY,startHeight=rect.height,viewportHeight=window.visualViewport?.height||window.innerHeight,maxHeight=Math.max(320,viewportHeight-8),minHeight=Math.min(Math.max(320,viewportHeight*.52),maxHeight);
    move=e=>{if(e.pointerId!==pointerId||!win.isConnected)return;const height=clamp(startHeight+startY-e.clientY,minHeight,maxHeight);win.style.setProperty("height",Math.round(height)+"px","important");win.classList.toggle("mobile-window-expanded",height>=maxHeight-24);};
   }else{
    const direction=handle?.getAttribute("data-direction")||"se",startLeft=rect.left-bounds.left,startTop=rect.top-bounds.top,startWidth=rect.width,startHeight=rect.height,minWidth=Math.min(260,Math.max(120,bounds.width-16)),minHeight=Math.min(150,Math.max(100,bounds.height-16)),startX=event.clientX,startY=event.clientY;
    move=e=>{
     if(e.pointerId!==pointerId||!win.isConnected||win.classList.contains("is-maximized"))return;
     const current=workspace.getBoundingClientRect(),dx=e.clientX-startX,dy=e.clientY-startY;let left=startLeft,top=startTop,width=startWidth,height=startHeight;
     if(direction.includes("e"))width=Math.min(Math.max(minWidth,startWidth+dx),Math.max(minWidth,current.width-startLeft-8));
     if(direction.includes("s"))height=Math.min(Math.max(minHeight,startHeight+dy),Math.max(minHeight,current.height-startTop-8));
     if(direction.includes("w")){left=Math.min(Math.max(8,startLeft+dx),startLeft+startWidth-minWidth);width=startWidth-(left-startLeft);}
     if(direction.includes("n")){top=Math.min(Math.max(8,startTop+dy),startTop+startHeight-minHeight);height=startHeight-(top-startTop);}
     left=clamp(left,8,current.width-Math.min(width,current.width-16)-8);top=clamp(top,8,current.height-Math.min(height,current.height-16)-8);
     width=Math.min(width,Math.max(minWidth,current.width-left-8));height=Math.min(height,Math.max(minHeight,current.height-top-8));
     win.style.left=left+"px";win.style.top=top+"px";win.style.width=width+"px";win.style.height=height+"px";
    };
   }
   const onMove=(e:PointerEvent)=>move(e);
   const onFinish=(e:PointerEvent)=>{if(e.pointerId!==pointerId)return;window.removeEventListener("pointermove",onMove,true);window.removeEventListener("pointerup",onFinish,true);window.removeEventListener("pointercancel",onFinish,true);try{if(captureTarget.hasPointerCapture(pointerId))captureTarget.releasePointerCapture(pointerId);}catch{};cleanupGesture=null;
    if(isDrag&&win.isConnected&&!win.classList.contains("is-maximized")){const current=workspace.getBoundingClientRect(),edge=14;if(e.clientY<=current.top+edge)window.setWindowMaximized?.(win,true);else if(e.clientX<=current.left+edge||e.clientX>=current.right-edge){const half=Math.max(260,Math.floor((current.width-24)/2));win.style.width=Math.min(half,current.width-16)+"px";win.style.height=Math.max(150,current.height-16)+"px";win.style.left=(e.clientX<=current.left+edge?8:Math.max(8,current.width-half-8))+"px";win.style.top="8px";}}
   };
   cleanupGesture=()=>{window.removeEventListener("pointermove",onMove,true);window.removeEventListener("pointerup",onFinish,true);window.removeEventListener("pointercancel",onFinish,true);try{if(captureTarget.hasPointerCapture(pointerId))captureTarget.releasePointerCapture(pointerId);}catch{}};
   window.addEventListener("pointermove",onMove,true);window.addEventListener("pointerup",onFinish,true);window.addEventListener("pointercancel",onFinish,true);
  };
  const onPointerDown=(event:PointerEvent)=>{
   const target=event.target as HTMLElement|null;
   const win=target?.closest<HTMLElement>(".window-shell");
   if(win&&!target?.closest(".window-controls")){focus(win);win.dispatchEvent(new CustomEvent("webos:window-focus"));}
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
    const dock=document.getElementById("dock"),from=win.getBoundingClientRect(),to=dock?.getBoundingClientRect();
    if(to){win.style.setProperty("--webos-minimize-x",`${to.left+to.width/2-(from.left+from.width/2)}px`);win.style.setProperty("--webos-minimize-y",`${to.top+to.height/2-(from.top+from.height/2)}px`);}
    else{win.style.setProperty("--webos-minimize-x","0px");win.style.setProperty("--webos-minimize-y","36px");}
    win.classList.add("is-minimized");win.classList.remove("is-mobile-active");win.inert=true;win.setAttribute("aria-hidden","true");
    win.dispatchEvent(new CustomEvent("webos:window-minimize"));
    document.body.classList.toggle("webos-maximized-open",!!document.querySelector("#window-workspace > .window-shell.is-maximized:not(.is-minimized):not(.is-closing)"));
    const remaining=Array.from(document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell")).filter(item=>item!==win&&!item.classList.contains("is-minimized")&&!item.classList.contains("is-closing")).sort((a,b)=>(Number.parseInt(b.style.zIndex||"0",10)||0)-(Number.parseInt(a.style.zIndex||"0",10)||0));
    if(remaining.length)focus(remaining[0]);else if(document.body.dataset.webosMode==="mobile")delete document.body.dataset.appOpen;
    window.dispatchEvent(new CustomEvent("webos:windows-changed"));
   }else if(button.classList.contains("maximize")){
    window.setWindowMaximized?.(win,!win.classList.contains("is-maximized"));win.dispatchEvent(new CustomEvent("webos:window-maximize",{detail:{maximized:win.classList.contains("is-maximized")}}));focus(win);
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
  workspace.addEventListener("pointerdown",onGestureStart,true);
  workspace.addEventListener("pointerdown",onPointerDown);
  workspace.addEventListener("click",onClick);
  workspace.addEventListener("dblclick",onDoubleClick);
  return()=>{finishGesture();workspace.removeEventListener("pointerdown",onGestureStart,true);workspace.removeEventListener("pointerdown",onPointerDown);workspace.removeEventListener("click",onClick);workspace.removeEventListener("dblclick",onDoubleClick);};
 },[]);
 return null;
}
