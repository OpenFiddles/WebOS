
let windowCount = 0;
const BASE_WINDOW_LAYER = 20;

function focusWindow(win) {
    if (!win || !win.isConnected) return;
    const mobile = document.body.dataset.webosMode === "mobile";
    const allWindows = Array.from(document.querySelectorAll("#window-workspace > .window-shell"))
        .filter(item => item !== win && !item.classList.contains("is-closing"))
        .sort((a,b) => (parseInt(a.style.zIndex) || BASE_WINDOW_LAYER) - (parseInt(b.style.zIndex) || BASE_WINDOW_LAYER));
    allWindows.forEach((item,index) => {
        const layer = BASE_WINDOW_LAYER + index;
        item.style.zIndex = String(layer);
        item.style.setProperty("--webos-window-layer", String(layer));
        if (mobile) {
            const wasActive = item.classList.contains("is-mobile-active");
            item.classList.remove("is-mobile-active");
            item.inert = true;
            item.setAttribute("aria-hidden", "true");
            if (wasActive) item.dispatchEvent(new CustomEvent("webos:window-deactivate"));
        }
    });
    const layer = BASE_WINDOW_LAYER + allWindows.length;
    win.style.zIndex = String(layer);
    win.style.setProperty("--webos-window-layer", String(layer));
    // A minimized window is inert on every platform. Clear that state before
    // focusing it so restored desktop windows accept pointer, mouse and touch input.
    win.inert = false;
    win.removeAttribute("inert");
    win.setAttribute("aria-hidden", "false");
    if (mobile) {
        win.classList.add("is-mobile-active");
        document.body.dataset.appOpen = "true";
        win.dispatchEvent(new CustomEvent("webos:window-activate"));
    }
    document.querySelectorAll(".TaskButton").forEach(button => {
        button.classList.toggle("active", button.dataset.windowId === win.id && !win.classList.contains("is-minimized"));
    });
}
function setWindowMaximized(win, maximize) {
    if (!win) return;
    if (document.body.dataset.webosMode === "mobile") {
        if (maximize && !win.classList.contains("mobile-window-expanded")) {
            win.dataset.mobileRestoreHeight = win.style.getPropertyValue("height") || "";
            win.classList.add("mobile-window-expanded");
            win.style.setProperty("height", "calc(100dvh - 8px)", "important");
        } else if (!maximize && win.classList.contains("mobile-window-expanded")) {
            win.classList.remove("mobile-window-expanded");
            const restoreHeight = win.dataset.mobileRestoreHeight || "";
            if (restoreHeight) win.style.setProperty("height", restoreHeight, "important");
            else win.style.removeProperty("height");
            delete win.dataset.mobileRestoreHeight;
        }
        return;
    }
    if (maximize && !win.classList.contains("is-maximized")) {
        win.dataset.restoreGeometry = JSON.stringify({left:win.style.left,top:win.style.top,width:win.style.width,height:win.style.height});
        win.classList.add("is-maximized");
        win.style.left = win.style.top = win.style.width = win.style.height = "";
    } else if (!maximize && win.classList.contains("is-maximized")) {
        win.classList.remove("is-maximized");
        try {
            const saved = JSON.parse(win.dataset.restoreGeometry || "{}");
            ["left","top","width","height"].forEach(key => { win.style[key] = saved[key] || ""; });
        } catch (_) {}
        delete win.dataset.restoreGeometry;
    }
    const anyMaximized = !!document.querySelector("#window-workspace > .window-shell.is-maximized:not(.is-minimized):not(.is-closing)");
    document.body.classList.toggle("webos-maximized-open", anyMaximized);
}
function createWindow(title, content) {
    const template = document.getElementById("WindowTemplate");
    if (!template) {
        console.error("System Error: WindowTemplate missing from DOM.");
        return null;
    }

    // Clone from template.content to extract the inner elements cleanly
    const winClone = template.content.cloneNode(true);
    const win = winClone.querySelector(".window-shell");
    if (!win) {
        console.error("System Error: .window-shell missing inside WindowTemplate.");
        return null;
    }

    // Attach the new window to the currently active virtual desktop.
    win.dataset.workspaceId = window.WebOSWorkspaces?.activeId?.() || "workspace-1";

    // Assign a unique runtime system tracking ID
    win.id = "Window_" + Date.now() + "_" + (typeof windowCount !== "undefined" ? windowCount++ : 0);

    // Populate metadata utilizing your exact lowercase template classes
    const titleText = win.querySelector(".window-title-text");
    if (titleText) titleText.textContent = title;

    // Check if content looks like a URL or relative HTML path, if so render isolated application iframe
    const bodyContainer = win.querySelector(".window-body");
    const isUrl = typeof content === "string" && /^(https?:\/\/|\.{0,2}\/|.*\.html(\?.*)?$)/i.test(content.trim());

    if (bodyContainer) {
        if (isUrl) {
            const iframe = document.createElement("iframe");
            iframe.src = content.trim();
            iframe.loading = "lazy";
            iframe.sandbox = "allow-scripts allow-forms allow-downloads";
            iframe.referrerPolicy = "no-referrer";
            iframe.className = "webos-html-app-frame";
            iframe.title = String(title || "WebOS HTML application");
            bodyContainer.appendChild(iframe);
        } else if (content instanceof HTMLElement) {
            bodyContainer.appendChild(content);
        } else {
            bodyContainer.innerHTML = content ?? "";
        }
    }

    // Dynamic cascade window positioning offsets
    win.style.left = (40 + Math.random() * 80) + "px";
    win.style.top = (80 + Math.random() * 80) + "px";

    // Desktop keeps freeform dragging; mobile gets its dedicated bottom-edge resize grip.
    if (document.body.dataset.webosMode !== "mobile" && typeof makeWindowDraggable === "function") makeWindowDraggable(win);
    if (typeof makeWindowResizable === "function") makeWindowResizable(win);
    if (typeof wireWindowButtons === "function") wireWindowButtons(win);

    // Mount inside workspace layer instead of the unconstrained body root
    const workspace = document.getElementById("window-workspace") || document.body;
    workspace.appendChild(win);

    // Generate responsive task tray navigation items
    const taskButton = document.createElement("button");
    taskButton.className = "TaskButton";
    taskButton.type = "button";
    taskButton.dataset.windowId = win.id;
    taskButton.dataset.workspaceId = win.dataset.workspaceId;
    taskButton.textContent = title;
    taskButton.title = title;
    taskButton.addEventListener("click", () => {
        if (win.classList.contains("is-minimized")) {
            win.classList.remove("is-minimized");
            win.inert = false;
            win.removeAttribute("inert");
            win.setAttribute("aria-hidden", "false");
            win.style.removeProperty("pointer-events");
        }
        document.body.classList.toggle("webos-maximized-open", !!document.querySelector("#window-workspace > .window-shell.is-maximized:not(.is-minimized):not(.is-closing)"));
        win.classList.remove("is-closing");
        focusWindow(win);
    });

    const taskbarApps = document.getElementById("taskbar-apps");
    if (taskbarApps) taskbarApps.appendChild(taskButton);

    // Focus tracking mechanics execution hooks
    const titleBar = win.querySelector(".window-titlebar");
    if (titleBar) {
        titleBar.addEventListener("pointerdown", () => focusWindow(win));
    }
    win.addEventListener("pointerdown", () => focusWindow(win));

    focusWindow(win);
    return win;
}

function makeWindowDraggable(win) {
    const titleBar = win.querySelector(".window-titlebar");
    if (!titleBar || titleBar.dataset.dragBound === "true") return;
    titleBar.dataset.dragBound = "true";
    titleBar.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || event.target.closest(".window-controls,button,input,select,textarea,a") || win.classList.contains("is-maximized")) return;
        const workspace = document.getElementById("window-workspace") || win.parentElement;
        if (!workspace) return;
        const bounds = workspace.getBoundingClientRect();
        const rect = win.getBoundingClientRect();
        const offsetX = event.clientX - rect.left, offsetY = event.clientY - rect.top;
        const pointerId = event.pointerId;
        event.preventDefault();
        try { titleBar.setPointerCapture(pointerId); } catch (_) {}
        const clamp = (value,min,max) => Math.min(Math.max(value,min),Math.max(min,max));
        const move = moveEvent => {
            if (!win.isConnected || win.classList.contains("is-maximized")) return;
            const current = workspace.getBoundingClientRect();
            const width = Math.min(win.getBoundingClientRect().width, Math.max(1,current.width-16));
            const height = Math.min(win.getBoundingClientRect().height, Math.max(1,current.height-16));
            const left = clamp(moveEvent.clientX-current.left-offsetX,8,current.width-width-8);
            const top = clamp(moveEvent.clientY-current.top-offsetY,8,current.height-height-8);
            win.style.left=left+"px";win.style.top=top+"px";
        };
        const finish = finishEvent => {
            titleBar.removeEventListener("pointermove",move);
            titleBar.removeEventListener("pointerup",finish);
            titleBar.removeEventListener("pointercancel",finish);
            try { if(titleBar.hasPointerCapture(pointerId))titleBar.releasePointerCapture(pointerId); } catch (_) {}
            if(!finishEvent||!win.isConnected||win.classList.contains("is-maximized"))return;
            const current=workspace.getBoundingClientRect(),edge=14;
            if(finishEvent.clientY<=current.top+edge){setWindowMaximized(win,true);return;}
            if(finishEvent.clientX<=current.left+edge||finishEvent.clientX>=current.right-edge){
                const half=Math.max(260,Math.floor((current.width-24)/2));
                win.style.width=Math.min(half,current.width-16)+"px";
                win.style.height=Math.max(150,current.height-16)+"px";
                win.style.left=(finishEvent.clientX<=current.left+edge?8:Math.max(8,current.width-half-8))+"px";
                win.style.top="8px";
            }
        };
        titleBar.addEventListener("pointermove",move);
        titleBar.addEventListener("pointerup",finish);
        titleBar.addEventListener("pointercancel",finish);
    });
}

function makeWindowResizable(win) {
    if (document.body.dataset.webosMode === "mobile") {
        const grip = win.querySelector(".mobile-window-resize-grip");
        if (!grip || grip.dataset.resizeBound === "true") return;
        grip.dataset.resizeBound = "true";
        grip.addEventListener("pointerdown", event => {
            if (event.button !== 0 || event.isPrimary === false) return;
            const startY = event.clientY, startHeight = win.getBoundingClientRect().height;
            const viewportHeight = window.visualViewport?.height || window.innerHeight;
            const maxHeight = Math.max(320, viewportHeight - 8);
            const minHeight = Math.min(Math.max(320, viewportHeight * 0.52), maxHeight);
            const pointerId = event.pointerId;
            event.preventDefault(); event.stopPropagation();
            try { grip.setPointerCapture(pointerId); } catch (_) {}
            const move = moveEvent => {
                if (moveEvent.pointerId !== pointerId || !win.isConnected) return;
                const nextHeight = Math.max(minHeight, Math.min(maxHeight, startHeight + startY - moveEvent.clientY));
                win.style.setProperty("height", Math.round(nextHeight) + "px", "important");
                win.classList.toggle("mobile-window-expanded", nextHeight >= maxHeight - 24);
            };
            const finish = finishEvent => {
                if (finishEvent && finishEvent.pointerId !== pointerId) return;
                window.removeEventListener("pointermove", move, true);
                window.removeEventListener("pointerup", finish, true);
                window.removeEventListener("pointercancel", finish, true);
                try { if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId); } catch (_) {}
            };
            window.addEventListener("pointermove", move, true);
            window.addEventListener("pointerup", finish, true);
            window.addEventListener("pointercancel", finish, true);
        });
        return;
    }
    const handles=win.querySelectorAll(".resize-handle");
    handles.forEach(handle=>{
        if(handle.dataset.resizeBound==="true")return;
        handle.dataset.resizeBound="true";
        handle.addEventListener("pointerdown",event=>{
            if(win.classList.contains("is-maximized")||event.button!==0||event.isPrimary===false)return;
            const workspace=document.getElementById("window-workspace")||win.parentElement;
            if(!workspace)return;
            const bounds=workspace.getBoundingClientRect(),rect=win.getBoundingClientRect();
            const direction=handle.getAttribute("data-direction")||"se",pointerId=event.pointerId;
            const startLeft=rect.left-bounds.left,startTop=rect.top-bounds.top,startWidth=rect.width,startHeight=rect.height;
            const minWidth=Math.min(260,Math.max(120,bounds.width-16)),minHeight=Math.min(150,Math.max(100,bounds.height-16));
            event.preventDefault();event.stopPropagation();
            try{handle.setPointerCapture(pointerId);}catch(_){}
            const resize=moveEvent=>{
                if(moveEvent.pointerId!==pointerId||!win.isConnected||win.classList.contains("is-maximized"))return;
                const current=workspace.getBoundingClientRect(),dx=moveEvent.clientX-event.clientX,dy=moveEvent.clientY-event.clientY;
                let left=startLeft,top=startTop,width=startWidth,height=startHeight;
                if(direction.includes("e"))width=Math.min(Math.max(minWidth,startWidth+dx),Math.max(minWidth,current.width-startLeft-8));
                if(direction.includes("s"))height=Math.min(Math.max(minHeight,startHeight+dy),Math.max(minHeight,current.height-startTop-8));
                if(direction.includes("w")){left=Math.min(Math.max(8,startLeft+dx),startLeft+startWidth-minWidth);width=startWidth-(left-startLeft);}
                if(direction.includes("n")){top=Math.min(Math.max(8,startTop+dy),startTop+startHeight-minHeight);height=startHeight-(top-startTop);}
                left=Math.max(8,Math.min(left,current.width-Math.min(width,current.width-16)-8));
                top=Math.max(8,Math.min(top,current.height-Math.min(height,current.height-16)-8));
                width=Math.min(width,Math.max(minWidth,current.width-left-8));
                height=Math.min(height,Math.max(minHeight,current.height-top-8));
                win.style.left=left+"px";win.style.top=top+"px";win.style.width=width+"px";win.style.height=height+"px";
            };
            const finish=finishEvent=>{
                if(finishEvent&&finishEvent.pointerId!==pointerId)return;
                window.removeEventListener("pointermove",resize,true);
                window.removeEventListener("pointerup",finish,true);
                window.removeEventListener("pointercancel",finish,true);
                try{if(handle.hasPointerCapture(pointerId))handle.releasePointerCapture(pointerId);}catch(_){}
            };
            // Capture on window as a fallback for browsers that retarget captured pointer events.
            window.addEventListener("pointermove",resize,true);
            window.addEventListener("pointerup",finish,true);
            window.addEventListener("pointercancel",finish,true);
        });
    });
}
function wireWindowButtons(win) {
    const closeBtn = win.querySelector(".close");
    const minimizeBtn = win.querySelector(".minimize");
    const maximizeBtn = win.querySelector(".maximize");

    if (closeBtn) {
        closeBtn.addEventListener("click", (event) => {
            event.stopPropagation();
            if (win.classList.contains("is-closing")) return;
            win.dispatchEvent(new CustomEvent("webos:window-close"));
            win.classList.add("is-closing");
            document.querySelector(`.TaskButton[data-window-id="${win.id}"]`)?.classList.remove("active");

            window.setTimeout(() => {
                win.remove();
                document.body.classList.toggle("webos-maximized-open", !!document.querySelector("#window-workspace > .window-shell.is-maximized:not(.is-minimized):not(.is-closing)"));
                document.querySelector(`.TaskButton[data-window-id="${win.id}"]`)?.remove();
                const remaining = Array.from(document.querySelectorAll("[id^='Window_']"))
                    .filter((item) => !item.classList.contains("is-minimized") && !item.classList.contains("is-closing"))
                    .sort((a, b) => (parseInt(b.style.zIndex) || 0) - (parseInt(a.style.zIndex) || 0));
                if (remaining.length) focusWindow(remaining[0]);
                else if (document.body.dataset.webosMode === "mobile") delete document.body.dataset.appOpen;
            }, 190);
        });
    }

    if (minimizeBtn) {
        minimizeBtn.addEventListener("click", (event) => {
            event.stopPropagation();
            win.classList.add("is-minimized");
            win.classList.remove("is-mobile-active");
            win.inert = true;
            win.setAttribute("aria-hidden", "true");
            document.body.classList.toggle("webos-maximized-open", !!document.querySelector("#window-workspace > .window-shell.is-maximized:not(.is-minimized):not(.is-closing)"));
            document.querySelector(`.TaskButton[data-window-id="${win.id}"]`)?.classList.remove("active");
            const remaining = Array.from(document.querySelectorAll("#window-workspace > .window-shell"))
                .filter(item => item !== win && !item.classList.contains("is-minimized") && !item.classList.contains("is-closing"))
                .sort((a, b) => (parseInt(b.style.zIndex) || 0) - (parseInt(a.style.zIndex) || 0));
            if (remaining.length) focusWindow(remaining[0]);
            else if (document.body.dataset.webosMode === "mobile") delete document.body.dataset.appOpen;
        });
    }

    if (maximizeBtn) {
        maximizeBtn.addEventListener("click", (event) => {
            event.stopPropagation();
            setWindowMaximized(win, !win.classList.contains("is-maximized"));
            focusWindow(win);
        });
    }
}




function launchApp(app) {
    return WebOSAppRegistry.launch((app || "terminal").toLowerCase());
}

window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin || !event.data || event.data.source !== "webos-terminal") return;
    if (event.data.action === "open-url") {
        try {
            const target = new URL(String(event.data.url || ""));
            if (target.protocol === "https:" || target.protocol === "http:") {
                window.open(target.href, "_blank", "noopener,noreferrer");
            }
        } catch (_) {}
    } else if (event.data.action === "launch-app") {
        launchApp(event.data.app);
    }
});

function openEmulator() {
    if (typeof closeLauncher === "function") closeLauncher();

    const shell = document.createElement("section");
    shell.className = "FlairOS-shell";

    const toolbar = document.createElement("div");
    toolbar.className = "EmulatorToolbar";

    const status = document.createElement("span");
    status.className = "EmulatorStatus";
    status.textContent = "FlairOS · hosted emulator";

    const makeButton = (label, title) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "EmulatorToolbarButton";
        button.textContent = label;
        button.title = title;
        return button;
    };

    const reloadButton = makeButton("↻", "Reload FlairOS");
    const openButton = makeButton("↗", "Open FlairOS in a new tab");
    const fullscreenButton = makeButton("⛶", "Enter fullscreen");
    toolbar.append(status, reloadButton, openButton, fullscreenButton);

    const frame = document.createElement("iframe");
    frame.className = "EmulatorFrame";
    frame.src = "https://openfiddles.github.io/FlairOS/";
    frame.title = "FlairOS emulator";
    frame.loading = "eager";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.allowFullscreen = true;
    frame.setAttribute("allow", "fullscreen; clipboard-read; clipboard-write");
    frame.setAttribute("sandbox", "allow-scripts allow-forms allow-pointer-lock allow-popups allow-popups-to-escape-sandbox allow-downloads");

    shell.appendChild(toolbar);
    shell.appendChild(frame);

    const win = createWindow("FlairOS Emulator", shell);
    if (!win) return;
    win.classList.add("EmulatorWindow");
    win.style.width = Math.min(window.innerWidth - 32, 1040) + "px";
    win.style.height = Math.min(window.innerHeight - 100, 720) + "px";
    win.style.left = Math.max(16, (window.innerWidth - parseInt(win.style.width, 10)) / 2) + "px";
    win.style.top = "58px";

    reloadButton.addEventListener("click", () => {
        frame.src = frame.src;
        status.textContent = "Reloading FlairOS…";
    });
    openButton.addEventListener("click", () => {
        window.open(frame.src, "_blank", "noopener,noreferrer");
    });
    fullscreenButton.addEventListener("click", async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await win.requestFullscreen();
        } catch (error) {
            status.textContent = "Fullscreen is unavailable in this browser.";
        }
    });
    frame.addEventListener("load", () => {
        status.textContent = "FlairOS loaded · hosted on GitHub Pages";
    });
}

[
    ["alpine", "FlairOS Emulator", "F", "Launch your hosted FlairOS environment", "openEmulator", true],
    ["files", "Files", "F", "Manage local files", "openFiles", true],
    ["notes", "Notes", "N", "Write and save notes", "openNotes", false],
    ["settings", "Better Settings", "S", "Tune your WebOS", "openSettings", true],
    ["wasm", "WASM Lab", "W", "Run local .wasm modules", "openWasmLab", false],
    ["calendar", "Calendar", "D", "Save dated events", "openCalendar", false],
    ["monitor", "System Monitor", "M", "Inspect desktop state", "openSystemMonitor", false],
    ["calculator", "Calculator", "C", "Open the calculator", "openCalculator", false],
    ["about", "About", "i", "About WebOS", "openAbout", false],
    ["docs", "Documentation", "📚", "Read the WebOS user and developer guide", "openDocumentation", false],
    ["animations", "Animation Studio", "✦", "Create and preview CSS motion", "openAnimationStudio", false],
    ["appcreator", "App Creator", "🧩", "Build and install custom WebOS apps", "openAppCreator", false]
].forEach(([id, name, icon, description, handler, dock]) => {
    WebOSAppRegistry.register({ id, name, icon, description, handler, dock });
});
WebOSFileSystem.ensureSeeded();
WebOSAppRegistry.render();

function updateClock() {
    document.getElementById("clock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

document.body.dataset.theme = localStorage.getItem("webos-theme") || "ocean";
document.body.dataset.liquidGlass = localStorage.getItem("webos-liquid-glass") === "true" ? "true" : "false";
document.body.dataset.dockPosition = localStorage.getItem("webos-dock-position") || "bottom";
document.body.dataset.motion = localStorage.getItem("webos-motion-style") || "smooth";
document.body.dataset.reducedMotion = localStorage.getItem("webos-reduced-motion") === "true" ? "true" : "false";
const savedAccent = localStorage.getItem("webos-accent");
if (savedAccent) document.body.style.setProperty("--accent", savedAccent);
const savedWallpaper = localStorage.getItem("webos-wallpaper") || "aurora";
const savedCustomWallpaper = localStorage.getItem("webos-custom-wallpaper");
document.body.dataset.wallpaper = savedCustomWallpaper ? "custom" : savedWallpaper;
if (savedCustomWallpaper) {
    document.body.style.backgroundImage = `linear-gradient(135deg, rgba(4, 10, 20, .30), rgba(4, 10, 20, .55)), url("${savedCustomWallpaper}")`;
    document.body.style.backgroundSize = "cover";
    document.body.style.backgroundPosition = "center";
}
updateClock();
setInterval(updateClock, 30000);
function updateDesktopClock() {
    const now = new Date();
    const clock = document.getElementById("desktop-clock");
    const date = document.getElementById("desktop-date");
    if (clock) clock.textContent = now.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
    if (date) date.textContent = now.toLocaleDateString([], {weekday:"long",month:"long",day:"numeric"});
}
updateDesktopClock();
setInterval(updateDesktopClock, 15000);
document.querySelectorAll("[data-desktop-app]").forEach(button => {
    button.addEventListener("click", () => {
        if (window.WebOSAppRegistry && typeof window.WebOSAppRegistry.launch === "function") {
            window.WebOSAppRegistry.launch(button.dataset.desktopApp);
        }
    });
});

// ---------------------------------------------------------------------------
// DESKTOP QUALITY-OF-LIFE: context menu and global keyboard shortcuts
// ---------------------------------------------------------------------------
(() => {
    const desktop = document.getElementById("Desktop");
    if (!desktop) return;

    let contextMenu = null;
    const closeContextMenu = () => {
        if (contextMenu) {
            contextMenu.remove();
            contextMenu = null;
        }
    };

    desktop.addEventListener("contextmenu", (event) => {
        if (event.target.closest("#taskbar, #dock, #Launcher, .window-shell, .DesktopShortcut, .WebOSContextMenu")) return;
        event.preventDefault();
        closeContextMenu();

        const menu = document.createElement("div");
        menu.className = "WebOSContextMenu";
        menu.setAttribute("role", "menu");
        menu.setAttribute("aria-label", "Desktop actions");

        const actions = [
            ["Open Launcher", "☰", () => document.getElementById("open-launcher")?.click()],
            ["Open Files", "📁", () => launchApp("files")],
            ["New Note", "📝", () => launchApp("notes")],
            ["Settings", "⚙", () => launchApp("settings")],
            ["Animation Studio", "✦", () => launchApp("animations")],
            ["System Monitor", "▤", () => launchApp("monitor")],
            ["Toggle Dock Position", "⇅", () => {
                const next = document.body.dataset.dockPosition === "top" ? "bottom" : "top";
                document.body.dataset.dockPosition = next;
                localStorage.setItem("webos-dock-position", next);
            }],
            ["Show Desktop", "▱", () => {
                document.querySelectorAll("#window-workspace > .window-shell").forEach(win => win.classList.add("is-minimized"));
                document.querySelectorAll(".TaskButton").forEach(button => button.classList.remove("active"));
            }],
            ["Refresh Desktop", "↻", () => {
                document.body.dataset.liquidGlass = localStorage.getItem("webos-liquid-glass") === "true" ? "true" : "false";
                document.body.dataset.theme = localStorage.getItem("webos-theme") || "ocean";
                window.WebOSAppRegistry?.render();
            }],
            ["New Desktop Folder", "＋", async () => {
                const name = window.prompt("Name your new folder:");
                if (!name || !name.trim()) return;
                const safeName = name.trim().replace(/[\/\\:*?"<>|]/g, "-");
                try {
                    await window.WebOSFileSystem.makeDirectory("/Desktop/" + safeName);
                    launchApp("files");
                } catch (error) {
                    window.alert("Could not create folder: " + error.message);
                }
            }]
        ];

        actions.forEach(([label, icon, action]) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "WebOSContextMenuItem";
            button.setAttribute("role", "menuitem");
            const glyph = document.createElement("span");
            glyph.textContent = icon;
            const caption = document.createElement("span");
            caption.textContent = label;
            button.append(glyph, caption);
            button.addEventListener("click", () => {
                closeContextMenu();
                action();
            });
            menu.appendChild(button);
        });

        document.body.appendChild(menu);
        contextMenu = menu;
        const left = Math.min(event.clientX, window.innerWidth - menu.offsetWidth - 8);
        const top = Math.min(event.clientY, window.innerHeight - menu.offsetHeight - 8);
        menu.style.left = Math.max(8, left) + "px";
        menu.style.top = Math.max(48, top) + "px";
    });

    document.addEventListener("pointerdown", (event) => {
        if (contextMenu && !contextMenu.contains(event.target)) closeContextMenu();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") closeContextMenu();

        // Ctrl+Alt shortcuts avoid stealing common browser and editor shortcuts.
        if (!(event.ctrlKey && event.altKey) || event.repeat) return;
        const target = event.target;
        if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;

        const shortcuts = {
            l: () => document.getElementById("open-launcher")?.click(),
            e: () => launchApp("files"),
            n: () => launchApp("notes"),
            s: () => launchApp("settings"),
            f: () => launchApp("alpine")
        };
        const action = shortcuts[event.key.toLowerCase()];
        if (action) {
            event.preventDefault();
            action();
        }
    });

    // Alt+F4 closes the topmost non-minimized WebOS window.
    document.addEventListener("keydown", (event) => {
        if (event.key !== "F4" || !event.altKey) return;
        const windows = Array.from(document.querySelectorAll("[id^='Window_']"))
            .filter((win) => !win.classList.contains("is-minimized") && !win.classList.contains("is-closing"))
            .sort((a, b) => (parseInt(b.style.zIndex) || 0) - (parseInt(a.style.zIndex) || 0));
        if (!windows.length) return;
        event.preventDefault();
        windows[0].querySelector(".close")?.click();
    });
})();


