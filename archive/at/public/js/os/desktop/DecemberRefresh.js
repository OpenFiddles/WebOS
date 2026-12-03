/* WebOS December Desktop Refresh runtime */
(() => {
  "use strict";
  const KEYS={density:"webos-density",taskbar:"webos-taskbar-position",auto:"webos-taskbar-autohide",launcher:"webos-launcher-mode",theme:"webos-ui-theme",window:"webos-custom-window-style"};
  const read=(key,fallback)=>{try{return localStorage.getItem(key)||fallback}catch(_){return fallback}};
  const write=(key,value)=>{try{localStorage.setItem(key,value)}catch(error){console.warn("[WebOS Refresh] Preference could not be saved",error)}};
  const valid=(value,allowed,fallback)=>allowed.includes(value)?value:fallback;
  function applyPreferences(){
    const density=valid(read(KEYS.density,"compact"),["compact","comfortable"],"compact");
    const taskbar=valid(read(KEYS.taskbar,"top"),["top","bottom"],"top");
    const theme=valid(read(KEYS.theme,"dark"),["dark","light","system"],"dark");
    const windowStyle=valid(read(KEYS.window,"custom"),["custom","compact"],"custom");
    document.body.dataset.webosDensity=density;
    document.body.dataset.taskbarPosition=taskbar;
    document.body.dataset.taskbarAutohide=String(read(KEYS.auto,"false")==="true");
    document.body.dataset.webosTheme=theme;
    document.body.dataset.webosWindowStyle=windowStyle;
    document.body.dataset.webosLauncherMode=valid(read(KEYS.launcher,"hybrid"),["hybrid","grid"],"hybrid");
    document.documentElement.style.setProperty("--taskbar-height",getComputedStyle(document.body).getPropertyValue("--webos-taskbar-size").trim()||"36px");
    document.body.classList.toggle("webos-refresh-light",theme==="light");
  }
  function addSettings(){
    if(typeof window.openSettings!=="function"||window.openSettings.__decemberRefresh)return;
    const original=window.openSettings;
    function refreshedSettings(){
      const win=original.apply(this,arguments);
      if(!win||win.querySelector("#webos-december-settings"))return win;
      const panel=win.querySelector(".AppPanel")||win;
      const section=document.createElement("section");
      section.id="webos-december-settings";section.className="webos-refresh-settings";
      section.innerHTML='<div><h3>December Desktop Environment</h3><p>Configure the desktop shell, launcher, taskbar, theme and window presentation. Changes apply immediately and are stored on this device.</p></div><div class="webos-refresh-grid"><div class="webos-refresh-field"><label for="wr-density">Desktop density</label><select id="wr-density"><option value="compact">Compact</option><option value="comfortable">Comfortable</option></select></div><div class="webos-refresh-field"><label for="wr-taskbar">Taskbar position</label><select id="wr-taskbar"><option value="top">Top</option><option value="bottom">Bottom</option></select></div><div class="webos-refresh-field"><label for="wr-auto">Taskbar visibility</label><select id="wr-auto"><option value="false">Always visible</option><option value="true">Auto-hide</option></select></div><div class="webos-refresh-field"><label for="wr-launcher">Launcher layout</label><select id="wr-launcher"><option value="hybrid">Hybrid · search and app grid</option><option value="grid">Full app grid</option></select></div><div class="webos-refresh-field"><label for="wr-theme">Interface theme</label><select id="wr-theme"><option value="dark">Dark</option><option value="light">Light</option><option value="system">Follow device</option></select></div><div class="webos-refresh-field"><label for="wr-window">Window decoration</label><select id="wr-window"><option value="custom">WebOS Custom</option><option value="compact">Compact Classic</option></select></div></div><div class="webos-refresh-actions"><button type="button" class="primary" id="wr-save">Apply preferences</button><button type="button" id="wr-reset">Reset desktop preferences</button></div><p class="webos-refresh-status" id="wr-status" role="status" aria-live="polite"></p>';
      // openSettings now builds a tabbed layout, so settings sections live
      // inside .settings-tab-panel rather than directly under .AppPanel.
      // Append to the Personalization panel instead of inserting against a
      // descendant reference (which throws NotFoundError).
      const destination=panel.querySelector(".settings-tab-panel")||panel;
      section.classList.add("settings-tab-panel-extension");
      destination.appendChild(section);
      const ids={density:"wr-density",taskbar:"wr-taskbar",auto:"wr-auto",launcher:"wr-launcher",theme:"wr-theme",window:"wr-window"};
      const values={density:read(KEYS.density,"compact"),taskbar:read(KEYS.taskbar,"top"),auto:read(KEYS.auto,"false"),launcher:read(KEYS.launcher,"hybrid"),theme:read(KEYS.theme,"dark"),window:read(KEYS.window,"custom")};
      Object.entries(ids).forEach(([key,id])=>{const el=section.querySelector("#"+id);if(el)el.value=values[key]});
      const status=section.querySelector("#wr-status");
      section.querySelector("#wr-save").addEventListener("click",()=>{
        const next={density:section.querySelector("#wr-density").value,taskbar:section.querySelector("#wr-taskbar").value,auto:section.querySelector("#wr-auto").value,launcher:section.querySelector("#wr-launcher").value,theme:section.querySelector("#wr-theme").value,window:section.querySelector("#wr-window").value};
        write(KEYS.density,next.density);write(KEYS.taskbar,next.taskbar);write(KEYS.auto,next.auto);write(KEYS.launcher,next.launcher);write(KEYS.theme,next.theme);write(KEYS.window,next.window);
        applyPreferences();status.textContent="Desktop preferences applied and saved.";
        document.dispatchEvent(new CustomEvent("webos:desktop-preferences-changed",{detail:next}));
      });
      section.querySelector("#wr-reset").addEventListener("click",()=>{
        Object.values(KEYS).forEach(key=>{try{localStorage.removeItem(key)}catch(_){}});
        applyPreferences();Object.entries(ids).forEach(([key,id])=>{section.querySelector("#"+id).value=({density:"compact",taskbar:"top",auto:"false",launcher:"hybrid",theme:"dark",window:"custom"})[key]});
        status.textContent="Desktop preferences restored to the December defaults.";
      });
      return win;
    }
    refreshedSettings.__decemberRefresh=true;window.openSettings=refreshedSettings;
  }
  function enhanceLauncher(){
    const launcher=document.getElementById("Launcher"),inner=launcher?.querySelector(".LauncherInner");
    if(!inner||inner.querySelector(".webos-launcher-subtitle"))return;
    const subtitle=document.createElement("p");subtitle.className="webos-launcher-subtitle";subtitle.textContent="Find an app or choose one from your workspace.";
    const header=inner.querySelector(".LauncherHeader");if(header)header.append(subtitle);
    const grid=document.getElementById("launcher-grid");
    if(grid){grid.setAttribute("aria-label","Installed applications");grid.setAttribute("role","grid")}
    const search=document.getElementById("launcher-search");if(search)search.setAttribute("aria-label","Search installed applications");
  }
  function clampWindows(){
    const workspace=document.getElementById("window-workspace");
    if(!workspace)return;
    const bounds=workspace.getBoundingClientRect();
    workspace.querySelectorAll(":scope > .window-shell:not(.is-maximized):not(.is-minimized):not(.is-closing)").forEach(win=>{
      const rect=win.getBoundingClientRect();
      const width=Math.min(rect.width,Math.max(220,bounds.width-8));
      const height=Math.min(rect.height,Math.max(150,bounds.height-8));
      let left=parseFloat(win.style.left)||rect.left-bounds.left;
      let top=parseFloat(win.style.top)||rect.top-bounds.top;
      left=Math.max(0,Math.min(left,bounds.width-width));
      top=Math.max(0,Math.min(top,bounds.height-height));
      win.style.left=left+"px";win.style.top=top+"px";
      if(rect.width>bounds.width-8)win.style.width=width+"px";
      if(rect.height>bounds.height-8)win.style.height=height+"px";
    });
  }
  function init(){
    applyPreferences();addSettings();enhanceLauncher();
    const workspace=document.getElementById("window-workspace");
    if(workspace){
      new MutationObserver(records=>{if(records.some(record=>record.addedNodes.length))requestAnimationFrame(clampWindows)}).observe(workspace,{childList:true});
      workspace.addEventListener("pointerup",()=>requestAnimationFrame(clampWindows),true);
    }
    document.addEventListener("pointermove",event=>{
      if(read(KEYS.auto,"false")!=="true")return;
      const bar=document.getElementById("taskbar");if(!bar)return;
      const rect=bar.getBoundingClientRect(),bottom=read(KEYS.taskbar,"top")==="bottom";
      const atEdge=bottom?event.clientY>=innerHeight-8:event.clientY<=8;
      const overBar=event.clientY>=rect.top&&event.clientY<=rect.bottom;
      bar.classList.toggle("webos-taskbar-peek",atEdge||overBar);
    },{passive:true});
    window.addEventListener("resize",()=>requestAnimationFrame(clampWindows));
    window.addEventListener("orientationchange",()=>setTimeout(clampWindows,100));
    window.addEventListener("webos:window-created",()=>requestAnimationFrame(clampWindows));
    window.addEventListener("storage",event=>{if(event.key&&Object.values(KEYS).includes(event.key))applyPreferences()});
    document.addEventListener("webos:desktop-preferences-changed",applyPreferences);
    if(window.matchMedia){const mq=window.matchMedia("(prefers-color-scheme: light)");mq.addEventListener?.("change",()=>{if(read(KEYS.theme,"dark")==="system")applyPreferences()})}
    document.querySelectorAll("#desktop-icons .DesktopShortcut").forEach(button=>button.setAttribute("draggable","true"));
    document.addEventListener("keydown",event=>{
      if((event.ctrlKey||event.metaKey)&&event.altKey&&event.key.toLowerCase()==="d"){event.preventDefault();window.openSettings?.()}
    });
    requestAnimationFrame(clampWindows);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
  window.WebOSDecemberRefresh=Object.freeze({apply:applyPreferences,clampWindows,version:"2026.12"});
})();