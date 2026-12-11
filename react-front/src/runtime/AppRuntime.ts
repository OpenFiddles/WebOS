import { launchUnkernel } from "./UnkernelApp";
import { WebOSAppClient, installAppCompatibility } from "./AppCompatibility";
import { launchIsolatedJavaScriptApp } from "./IsolatedAppRuntime";
import { createElement } from "react";
import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { FilesApp } from "../files/FilesApp";
import { SettingsApp } from "../settings/SettingsApp";
import { ExperimentalSettingsProvider } from "../settings/ExperimentalSettingsContext";
import { NotesApp } from "../notes/NotesApp";
import { CalendarApp } from "../calendar/CalendarApp";
import { ChappleApp } from "../chapple/ChappleApp";
import { AppCreatorApp } from "../appcreator/AppCreatorApp";
import { PaintApp } from "../paint/PaintApp";
import { WASMLabApp } from "../wasm/WASMLabApp";
import { AppManagerApp } from "../appmanager/AppManagerApp";
import { WorkspaceManagerApp } from "../shell/WorkspaceManager";
import { AboutWebOSApp, CalculatorApp, HardwareManagerApp, NetworkManagerApp, StorageManagerApp, SystemMonitorApp, TaskManagerApp } from "../apps/SystemApps";
import { ReleaseLogApp } from "../apps/ReleaseLogApp";
import { MigrationGuideApp } from "../apps/MigrationGuideApp";
import { AppGlyph } from "../shell/AppGlyph";
type AppDefinition = {
  id: string;
  name?: string;
  description?: string;
  icon?: string;
  dock?: boolean;
  handler?: string | ((api: unknown, argument?: unknown) => unknown);
  [key: string]: unknown;
};
type AppRegistry = {
  all: () => AppDefinition[];
  register: (definition: AppDefinition) => void;
  launch: (id: string, argument?: unknown) => unknown;
  render: () => void;
  unregister: (id: string) => boolean;
  isBuiltin: (id: string) => boolean;
  exportManifest: () => Record<string, unknown>;
  downloadManifest: () => Record<string, unknown>;
  validateManifest: (data: any) => AppDefinition[];
  restoreWindows: () => Promise<void>;
};
declare global {
  interface Window {
    WebOSAppRegistry?: AppRegistry;
    WebOSAppClient?: new (appId: string) => unknown;
    WebOSIsolatedApps?: { launch: (app: any, argument?: unknown, api?: unknown) => HTMLElement | null };
    createWindow?: (title: string, content: string | HTMLElement) => HTMLElement | null;
    focusWindow?: (win: HTMLElement) => void;
    setWindowMaximized?: (win: HTMLElement, maximize: boolean) => void;
  }
}

const windowSelector = "#window-workspace .window-shell";
const appDefinitions = new Map<string, AppDefinition>();
const inFlightLaunches = new Map<string, Promise<unknown>>();
let windowSequence = 0;
const builtInIds = new Set<string>();

const DESKTOP_PREFS_KEY = "webos-desktop-preferences-v1";
type DesktopPreferences = { theme: string; density: "compact" | "comfortable"; taskbarPosition: "bottom" | "top"; dockVisible: boolean };
function readDesktopPreferences(): DesktopPreferences {
  const defaults: DesktopPreferences = { theme: "ocean", density: "compact", taskbarPosition: "bottom", dockVisible: true };
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(DESKTOP_PREFS_KEY) || "{}") }; }
  catch { return defaults; }
}
function applyDesktopPreferences(prefs = readDesktopPreferences()) {
  document.body.dataset.theme = prefs.theme;
  document.body.dataset.webosDensity = prefs.density;
  document.body.dataset.webosTaskbarPosition = prefs.taskbarPosition;
  document.body.classList.toggle("webos-hide-dock", !prefs.dockVisible);
}
const WINDOW_STATE_KEY = "webos-window-state-v1";
type SavedWindowState = { appId: string; left: string; top: string; width: string; height: string; maximized: boolean; minimized: boolean; z: number };
let restoringWindows = false;
let saveWindowTimer: number | undefined;
function readSavedWindows(): SavedWindowState[] {
  try {
    const value = JSON.parse(localStorage.getItem(WINDOW_STATE_KEY) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is SavedWindowState => !!item && typeof item.appId === "string" && appDefinitions.has(item.appId));
  } catch { return []; }
}
function saveWindowState() {
  if (restoringWindows) return;
  if (saveWindowTimer) clearTimeout(saveWindowTimer);
  saveWindowTimer = window.setTimeout(() => {
    const windows = [...document.querySelectorAll<HTMLElement>(windowSelector)]
      .filter(win => !!win.dataset.webosAppId && !win.classList.contains("is-closing"))
      .map(win => ({
        appId: win.dataset.webosAppId!,
        left: win.style.left, top: win.style.top, width: win.style.width, height: win.style.height,
        maximized: win.classList.contains("is-maximized"),
        minimized: win.classList.contains("is-minimized"),
        z: Number.parseInt(win.style.zIndex || "0", 10) || 0
      }));
    try { localStorage.setItem(WINDOW_STATE_KEY, JSON.stringify(windows.slice(-24))); } catch { /* Storage may be unavailable or full. */ }
  }, 90);
}
async function restoreSavedWindows() {
  const saved = readSavedWindows();
  if (!saved.length) return;
  restoringWindows = true;
  const restored: Array<{ win: HTMLElement; state: SavedWindowState }> = [];
  try {
    for (const state of saved.sort((a, b) => a.z - b.z)) {
      if (windowsForApp(state.appId).length) continue;
      const pending = launchSavedApp(state.appId);
      const win = pending instanceof Promise ? await pending : pending;
      if (!win) continue;
      if (state.left) win.style.left = state.left;
      if (state.top) win.style.top = state.top;
      if (state.width) win.style.width = state.width;
      if (state.height) win.style.height = state.height;
      if (state.maximized) setWindowMaximized(win, true);
      restored.push({ win, state });
    }
    restored.forEach(({ win, state }) => {
      if (state.minimized) {
        win.classList.add("is-minimized");
        win.inert = true;
        win.setAttribute("aria-hidden", "true");
      }
    });
    const active = restored.filter(item => !item.state.minimized).at(-1)?.win;
    if (active) focusWindow(active);
  } finally {
    restoringWindows = false;
    saveWindowState();
  }
}
function launchSavedApp(id: string): HTMLElement | Promise<HTMLElement | null> | null {
  const definition = appDefinitions.get(id);
  if (!definition) return null;
  const result = createNativeAppWindow(definition);
  const tag = (win: HTMLElement | null) => {
    if (win) {
      win.dataset.webosAppId = id;
      window.dispatchEvent(new CustomEvent("webos:windows-changed"));
    }
    return win;
  };
  return result instanceof Promise ? result.then(tag) : tag(result);
}


function publishApps() {
  window.dispatchEvent(new CustomEvent("webos:apps-changed", {
    detail: { apps: [...appDefinitions.values()].map(app => ({ ...app, builtin: builtInIds.has(app.id) })) }
  }));
}
function focusExisting(win: HTMLElement) {
  win.classList.remove("is-minimized", "is-closing");
  win.inert = false;
  win.removeAttribute("aria-hidden");
  window.focusWindow?.(win);
  window.dispatchEvent(new CustomEvent("webos:windows-changed"));
}
function windowsForApp(id: string) {
  return [...document.querySelectorAll<HTMLElement>(windowSelector)].filter(win => win.dataset.webosAppId === id && !win.classList.contains("is-closing"));
}
function showLaunchError(title: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  console.error("[WebOS App Runtime] Launch failed:", title, error);
  const content = document.createElement("p");
  content.className = "webos-app-launch-error";
  content.textContent = "The app could not start: " + message;
  window.createWindow?.(title + " — Error", content);
}
function manifestFromApps() {
  return {
    format: "webos-app-registry-manifest",
    version: 1,
    generatedAt: new Date().toISOString(),
    apps: [...appDefinitions.values()].map(app => ({
      id: app.id, name: app.name || app.id, description: app.description || "",
      icon: app.icon || "▣", dock: !!app.dock, version: String(app.version || "1.0.0"),
      runtimeType: app.runtimeType || "typescript", entry: app.entry || "",
      permissions: Array.isArray(app.permissions) ? app.permissions : []
    }))
  };
}


function focusWindow(win: HTMLElement) {
  if (!win?.isConnected) return;
  const mobile = document.body.dataset.webosMode === "mobile";
  const others = [...document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell")]
    .filter(item => item !== win && !item.classList.contains("is-closing"))
    .sort((a, b) => (Number.parseInt(a.style.zIndex || "20", 10) || 20) - (Number.parseInt(b.style.zIndex || "20", 10) || 20));
  others.forEach((item, index) => {
    const layer = 20 + index;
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
  const layer = 20 + others.length;
  win.style.zIndex = String(layer);
  win.style.setProperty("--webos-window-layer", String(layer));
  win.inert = false;
  win.removeAttribute("inert");
  win.setAttribute("aria-hidden", "false");
  if (mobile) {
    win.classList.add("is-mobile-active");
    document.body.dataset.appOpen = "true";
    win.dispatchEvent(new CustomEvent("webos:window-activate"));
  }
  window.dispatchEvent(new CustomEvent("webos:windows-changed"));
}
function setWindowMaximized(win: HTMLElement, maximize: boolean) {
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
    win.dataset.restoreGeometry = JSON.stringify({ left: win.style.left, top: win.style.top, width: win.style.width, height: win.style.height });
    win.classList.add("is-maximized");
    win.style.left = win.style.top = win.style.width = win.style.height = "";
    win.style.setProperty("inset","8px","important");
    win.style.setProperty("width","auto","important");
    win.style.setProperty("height","auto","important");
    win.style.setProperty("max-width","none","important");
    win.style.setProperty("max-height","none","important");
  } else if (!maximize && win.classList.contains("is-maximized")) {
    win.classList.remove("is-maximized");
    try {
      const saved = JSON.parse(win.dataset.restoreGeometry || "{}");
      win.style.removeProperty("inset"); win.style.removeProperty("max-width"); win.style.removeProperty("max-height");
      (["left", "top", "width", "height"] as const).forEach(key => { win.style[key] = saved[key] || ""; });
    } catch { /* Ignore malformed restore geometry and retain current layout. */ }
    delete win.dataset.restoreGeometry;
  }
  const anyMaximized = !!document.querySelector("#window-workspace > .window-shell.is-maximized:not(.is-minimized):not(.is-closing)");
  document.body.classList.toggle("webos-maximized-open", anyMaximized);
}
function createWindow(title: string, content: string | HTMLElement | null = ""): HTMLElement | null {
  const workspace = document.getElementById("window-workspace");
  if (!workspace) {
    console.error("[WebOS Window Runtime] React desktop workspace is missing.");
    return null;
  }

  const win = document.createElement("section");
  win.className = "window-shell glass";
  win.setAttribute("role", "dialog");
  win.setAttribute("aria-modal", "false");
  win.dataset.workspaceId = (window as any).WebOSWorkspaces?.activeId?.() || "workspace-1";
  win.id = "Window_" + Date.now() + "_" + windowSequence++;

  const resizeHandles: Array<[string, string]> = [
    ["top", "n"], ["right", "e"], ["bottom", "s"], ["left", "w"], ["corner-se", "se"]
  ];
  resizeHandles.forEach(([name, direction]) => {
    const handle = document.createElement("div");
    handle.className = "resize-handle " + name;
    handle.dataset.direction = direction;
    handle.setAttribute("aria-hidden", "true");
    win.appendChild(handle);
  });

  const titlebar = document.createElement("header");
  titlebar.className = "window-titlebar";
  const titleContent = document.createElement("div");
  titleContent.className = "window-title-content";
  const icon = document.createElement("span");
  icon.className = "window-icon";
  icon.style.cssText = "display:inline-flex;vertical-align:-2px;margin-right:6px;opacity:.85";
  icon.setAttribute("aria-hidden", "true");
  const titleText = document.createElement("span");
  titleText.className = "window-title-text";
  titleText.textContent = String(title || "Application");
  titleContent.append(icon, titleText);

  const controls = document.createElement("nav");
  controls.className = "window-controls";
  controls.setAttribute("aria-label", "Window Management Actions");
  const makeControl = (kind: string, label: string, symbol: string) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "win-btn " + kind;
    button.setAttribute("aria-label", label);
    button.title = label.replace(" Window", "");
    button.textContent = symbol;
    return button;
  };
  if (document.body.dataset.webosMode === "mobile") {
    controls.append(makeControl("mobile-switcher", "Open app switcher", "▦"));
    controls.append(makeControl("mobile-home", "Return to home", "⌂"));
  }
  controls.append(
    makeControl("minimize", "Minimize Window", "−"),
    makeControl("maximize", "Maximize Window", "□"),
    makeControl("close", "Close Window", "×")
  );
  titlebar.append(titleContent, controls);
  win.appendChild(titlebar);

  const body = document.createElement("main");
  body.className = "window-body";
  const isUrl = typeof content === "string" && /^(https?:\/\/|\.{0,2}\/|.*\.html(\?.*)?$)/i.test(content.trim());
  if (isUrl && typeof content === "string") {
    const frame = document.createElement("iframe");
    frame.src = content.trim();
    frame.loading = "lazy";
    frame.sandbox.add("allow-scripts", "allow-forms", "allow-downloads");
    frame.referrerPolicy = "no-referrer";
    frame.className = "webos-html-app-frame";
    frame.title = String(title || "SparkOS HTML application");
    body.appendChild(frame);
  } else if (content instanceof HTMLElement) {
    body.appendChild(content);
  } else if (typeof content === "string") {
    body.innerHTML = content;
  }
  win.appendChild(body);

  const offset = (windowSequence % 7) * 28;
  const viewportWidth = Math.max(320, window.innerWidth);
  const viewportHeight = Math.max(240, window.innerHeight);
  win.style.left = Math.max(8, Math.min(48 + offset, viewportWidth - 320)) + "px";
  win.style.top = Math.max(8, Math.min(48 + offset, viewportHeight - 220)) + "px";
  workspace.appendChild(win);
  window.dispatchEvent(new CustomEvent("webos:windows-changed"));
  focusWindow(win);
  return win;
}

function mountTitlebarGlyph(win: HTMLElement, appId: string) {
  const slot = win.querySelector<HTMLElement>(".window-title-content .window-icon");
  if (!slot || slot.dataset.glyphMounted) return;
  slot.dataset.glyphMounted = "1";
  const root = createRoot(slot);
  root.render(createElement(AppGlyph, { id: appId, size: 15 }));
  const observer = new MutationObserver(() => {
    if (win.isConnected) return;
    root.unmount();
    observer.disconnect();
  });
  observer.observe(document.getElementById("window-workspace") || document.body, { childList: true, subtree: true });
}
function panel(title: string, description: string): HTMLElement {
  const root = document.createElement("section");
  root.className = "webos-native-app";
  const heading = document.createElement("h2");
  heading.textContent = title;
  const intro = document.createElement("p");
  intro.textContent = description;
  root.append(heading, intro);
  return root;
}
function nativeApp(id: string, name: string, description: string, icon: string, dock = false): AppDefinition {
  return { id, name, description, icon, dock, builtin: true };
}
const nativeApps: AppDefinition[] = [
  nativeApp("files","File Explorer","Browse your SparkOS files","📁",true),
  nativeApp("notes","Notes","Write and organize notes","📝"),
  nativeApp("settings","Settings","Configure your SparkOS environment","⚙️",true),
  nativeApp("calendar","Calendar","Dates and events","📅",true),
  nativeApp("chapple","Chapple","Global realtime chat","💬",true),
  nativeApp("calculator","Calculator","Everyday calculations","🧮"),
  nativeApp("about","About SparkOS","System information","ℹ️"),
  nativeApp("monitor","System Monitor","Inspect runtime status","📊"),
  nativeApp("taskmanager","Task Manager","Manage open application windows","📋"),
  nativeApp("hardware","Hardware Manager","Browser-supported hardware capabilities","🔌"),
  nativeApp("storage","Storage Manager","Inspect browser storage","💾"),
  nativeApp("network","Network Manager","Inspect network connectivity","🌐"),
  nativeApp("workspaces","Workspace Manager","Manage virtual desktops","▦"),
  nativeApp("paint","Paint","Create simple drawings","🎨"),
  nativeApp("appcreator","App Creator","Create SparkOS applications","🛠️"),
  nativeApp("unkernel","Unkernel Linux","Linux environment integration","🐧"),
  nativeApp("wasm","WASM Lab","WebAssembly development tools","🧩"),
  nativeApp("appmanager","App Manager","Manage installed applications","🗂️"),
  nativeApp("release-log","Release Log","Live updates from the SparkOS main branch","📰"),
  nativeApp("migration-guide","Migration Guide","Explore the new SparkOS after the migration","✨")
];
function evaluateMathExpression(source: string): number {
  const input = String(source || "").trim();
  if (!input || input.length > 128) throw new Error("Enter a calculation up to 128 characters.");
  const tokens = input.match(/(?:\d+(?:\.\d*)?|\.\d+)|[()+\-*/%^]/g) || [];
  if (tokens.join("") !== input.replace(/\s+/g, "")) throw new Error("Use numbers, parentheses, and + − × ÷ % ^ only.");
  let index = 0;
  const primary = (): number => {
    const token = tokens[index];
    if (token === "(") { index++; const value = additive(); if (tokens[index] !== ")") throw new Error("Missing closing parenthesis."); index++; return value; }
    if (token && /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) { index++; return Number(token); }
    throw new Error("Expected a number.");
  };
  const power = (): number => { const base = primary(); if (tokens[index] === "^") { index++; return Math.pow(base, unary()); } return base; };
  const unary = (): number => { if (tokens[index] === "+") { index++; return unary(); } if (tokens[index] === "-") { index++; return -unary(); } return power(); };
  const multiplicative = (): number => { let value = unary(); while (["*","/","%"].includes(tokens[index] || "")) { const operator = tokens[index++]; const right = unary(); if (operator === "*") value *= right; else if (operator === "/") value /= right; else value %= right; } return value; };
  const additive = (): number => { let value = multiplicative(); while (tokens[index] === "+" || tokens[index] === "-") { const operator = tokens[index++]; const right = multiplicative(); value = operator === "+" ? value + right : value - right; } return value; };
  const result = additive();
  if (index !== tokens.length) throw new Error("Unexpected input in calculation.");
  if (!Number.isFinite(result)) throw new Error("The result is not a finite number.");
  return Number(result.toPrecision(12));
}

function createNativeAppWindow(app: AppDefinition, _argument?: unknown): HTMLElement | Promise<HTMLElement | null> | null {
  if(app.linuxApp===true){
    const mount=document.createElement("section");mount.className="sparkos-linux-app-window";mount.style.cssText="height:100%;min-height:0;display:flex;flex-direction:column;gap:12px;padding:18px;box-sizing:border-box;color:var(--text-primary,inherit)";
    const heading=document.createElement("h2");heading.textContent=String(app.name||"Linux application");heading.style.cssText="font-size:18px;font-weight:600;margin:0";
    const detail=document.createElement("p");detail.textContent="Registered from "+String(app.desktopFile||"Debian desktop entry");detail.style.cssText="margin:0;opacity:.7;font-size:12px";
    const status=document.createElement("p");status.textContent="Starting Linux application…";status.style.cssText="margin:0;font-size:13px";
    const output=document.createElement("pre");output.textContent="SparkOS Native Window · Unkernel";output.style.cssText="white-space:pre-wrap;overflow:auto;flex:1;min-height:0;margin:0;padding:12px;border-radius:10px;background:var(--surface-secondary,rgba(127,127,127,.12));font:12px ui-monospace,monospace";
    mount.append(heading,detail,status,output);
    const win=createWindow(String(app.name||"Linux App"),mount);
    if(win){win.dataset.webosLinuxAppId=String(app.id);const launch=window.SparkOSKernelAPI?.launchLinuxApp; if(typeof launch==="function"){void launch(app as any).then(result=>{status.textContent=result.message;output.textContent=result.started?"The process is running in Unkernel. The native Wayland surface attachment is the next display-bridge step.":result.message;}).catch(error=>{status.textContent="Could not launch";output.textContent=error instanceof Error?error.message:String(error);});}else{status.textContent="KernelAPI is unavailable.";}}
    return win;
  }
  if (app.handler) {
    const handler = typeof app.handler === "string" ? (window as unknown as Record<string, unknown>)[app.handler] : app.handler;
    if (typeof handler === "function") {
      const before = new Set([...document.querySelectorAll<HTMLElement>(windowSelector)]);
      const resolveWindow = (value: unknown): HTMLElement | null => {
        if (value instanceof HTMLElement) return value;
        return [...document.querySelectorAll<HTMLElement>(windowSelector)].find(candidate => !before.has(candidate)) || null;
      };
      const result = handler(new WebOSAppClient(app.id), _argument);
      if (result && typeof (result as Promise<unknown>).then === "function") return Promise.resolve(result).then(resolveWindow);
      return resolveWindow(result);
    }
  }
  if (app.id === "release-log" || app.id === "migration-guide") {
    const mount=document.createElement("div");
    mount.className=app.id==="release-log"?"webos-release-log-mount h-full min-h-0":"webos-migration-guide-mount h-full min-h-0";
    const win=createWindow(app.id==="release-log"?"Release Log":"Migration Guide",mount);
    if(win){const root=createRoot(mount);root.render(createElement(app.id==="release-log"?ReleaseLogApp:MigrationGuideApp));const observer=new MutationObserver(()=>{if(!win.isConnected){root.unmount();observer.disconnect();}});observer.observe(document.getElementById("window-workspace")||document.body,{childList:true,subtree:true});}
    return win;
  }
  if (app.id === "workspaces") { const mount=document.createElement("div"); mount.className="webos-workspaces-mount h-full min-h-0"; const win=createWindow("Workspace Manager",mount); if(win){const root=createRoot(mount);root.render(createElement(WorkspaceManagerApp));const observer=new MutationObserver(()=>{if(!win.isConnected){root.unmount();observer.disconnect();}});observer.observe(document.getElementById("window-workspace")||document.body,{childList:true,subtree:true});} return win; }
  if (app.id === "taskmanager" || app.id === "monitor" || app.id === "hardware" || app.id === "storage" || app.id === "network" || app.id === "calculator" || app.id === "about") {
    const mounts: Record<string, { title: string; component: ComponentType }> = {
      taskmanager: { title: "Task Manager", component: TaskManagerApp },
      monitor: { title: "System Monitor", component: SystemMonitorApp },
      hardware: { title: "Hardware Manager", component: HardwareManagerApp },
      storage: { title: "Storage Manager", component: StorageManagerApp },
      network: { title: "Network Manager", component: NetworkManagerApp },
      calculator: { title: "Calculator", component: CalculatorApp },
      about: { title: "About SparkOS", component: AboutWebOSApp }
    };
    const definition = mounts[app.id];
    const mount = document.createElement("div");
    mount.className = "webos-system-app-mount h-full min-h-0";
    const win = createWindow(definition.title, mount);
    if (win) {
      const root = createRoot(mount);
      root.render(createElement(definition.component));
      const observer = new MutationObserver(() => { if (!win.isConnected) { root.unmount(); observer.disconnect(); } });
      observer.observe(document.getElementById("window-workspace") || document.body, { childList: true, subtree: true });
    }
    return win;
  }
  if (app.id === "unkernel") return launchUnkernel(createWindow);
  if (app.id === "wasm") {
    const mount=document.createElement("div");mount.className="webos-wasm-mount";
    const win=createWindow("WASM Lab",mount);
    if(win){const root=createRoot(mount);root.render(createElement(WASMLabApp));const observer=new MutationObserver(()=>{if(!win.isConnected){root.unmount();observer.disconnect();}});observer.observe(document.getElementById("window-workspace")||document.body,{childList:true,subtree:true});}
    return win;
  }
  if (app.id === "appmanager") {
    const mount=document.createElement("div");mount.className="webos-appmanager-mount";
    const win=createWindow("App Manager",mount);
    if(win){const root=createRoot(mount);root.render(createElement(AppManagerApp));const observer=new MutationObserver(()=>{if(!win.isConnected){root.unmount();observer.disconnect();}});observer.observe(document.getElementById("window-workspace")||document.body,{childList:true,subtree:true});}
    return win;
  }
  if (app.id === "paint") {
    const mount = document.createElement("div");
    mount.className = "webos-paint-mount";
    const win = createWindow("Paint", mount);
    if (win) {
      const root = createRoot(mount);
      root.render(createElement(PaintApp));
      const observer = new MutationObserver(() => { if (!win.isConnected) { root.unmount(); observer.disconnect(); } });
      observer.observe(document.getElementById("window-workspace") || document.body, { childList: true, subtree: true });
    }
    return win;
  }
  if (app.id === "files") {
    const mount = document.createElement("div");
    mount.className = "webos-files-mount";
    const win = createWindow("File Explorer", mount);
    if (win) {
      const root = createRoot(mount);
      root.render(createElement(FilesApp));
      const observer = new MutationObserver(() => { if (!win.isConnected) { root.unmount(); observer.disconnect(); } });
      observer.observe(document.getElementById("window-workspace") || document.body, { childList: true, subtree: true });
    }
    return win;
  }
  if (app.id === "chapple") {
    const mount = document.createElement("div");
    mount.className = "webos-chapple-mount";
    const win = createWindow("Chapple", mount);
    if (win) {
      const root = createRoot(mount);
      root.render(createElement(ChappleApp));
      const observer = new MutationObserver(() => { if (!win.isConnected) { root.unmount(); observer.disconnect(); } });
      observer.observe(document.getElementById("window-workspace") || document.body, { childList: true, subtree: true });
    }
    return win;
  }
  if (app.id === "notes" || app.id === "calendar") {
    const mount = document.createElement("div");
    mount.className = app.id === "notes" ? "webos-notes-mount" : "webos-calendar-mount";
    const win = createWindow(app.id === "notes" ? "Notes" : "Calendar", mount);
    if (win) {
      const root = createRoot(mount);
      root.render(createElement(app.id === "notes" ? NotesApp : CalendarApp));
      const observer = new MutationObserver(() => { if (!win.isConnected) { root.unmount(); observer.disconnect(); } });
      observer.observe(document.getElementById("window-workspace") || document.body, { childList: true, subtree: true });
    }
    return win;
  }
  if (app.id === "appcreator") {
    const mount = document.createElement("div");
    mount.className = "webos-appcreator-mount";
    const win = createWindow("App Creator", mount);
    if (win) {
      const root = createRoot(mount);
      root.render(createElement(AppCreatorApp));
      const observer = new MutationObserver(() => { if (!win.isConnected) { root.unmount(); observer.disconnect(); } });
      observer.observe(document.getElementById("window-workspace") || document.body, { childList: true, subtree: true });
    }
    return win;
  }
  if (app.id === "settings") {
    const mount = document.createElement("div");
    mount.className = "webos-settings-mount";
    const win = createWindow("Settings", mount);
    if (win) {
      const root = createRoot(mount);
      root.render(createElement(ExperimentalSettingsProvider, null, createElement(SettingsApp)));
      const observer = new MutationObserver(() => { if (!win.isConnected) { root.unmount(); observer.disconnect(); } });
      observer.observe(document.getElementById("window-workspace") || document.body, { childList: true, subtree: true });
    }
    return win;
  }
  const name = String(app.name || app.id);
  const root = panel(name, String(app.description || "SparkOS application"));
  const status = document.createElement("p");
  status.className = "webos-native-app-status";
  status.textContent = "Running in the native TypeScript application runtime.";
  root.append(status);
  if (app.id === "files") {
    const list = document.createElement("div");
    list.className = "webos-native-file-list";
    const locations = ["Home","Documents","Downloads","Pictures","Music","Videos","Linux"];
    locations.forEach(location => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "webos-native-file-location";
      item.textContent = "📁  " + location;
      item.addEventListener("click", () => { status.textContent = location + " · Filesystem provider is being connected."; });
      list.append(item);
    });
    root.append(list);
  } else if (app.id === "notes") {
    const editor = document.createElement("textarea");
    editor.className = "webos-native-notes-editor";
    editor.setAttribute("aria-label","Note contents");
    editor.placeholder = "Start writing…";
    editor.value = localStorage.getItem("webos-native-notes") || "";
    const save = document.createElement("button");
    save.type = "button"; save.textContent = "Save note";
    save.addEventListener("click", () => { localStorage.setItem("webos-native-notes",editor.value); status.textContent = "Saved on this device."; });
    root.append(editor,save);
  } else if (app.id === "calculator") {
    const display = document.createElement("input");
    display.type = "text"; display.inputMode = "decimal"; display.placeholder = "Enter a calculation";
    display.setAttribute("aria-label", "Calculation");
    const result = document.createElement("output"); result.setAttribute("aria-live", "polite");
    const calculate = document.createElement("button"); calculate.type = "button"; calculate.textContent = "Calculate";
    calculate.addEventListener("click", () => { try { result.textContent = String(evaluateMathExpression(display.value)); } catch (error) { result.textContent = error instanceof Error ? error.message : "Invalid calculation"; } });
    display.addEventListener("keydown", event => { if (event.key === "Enter") calculate.click(); });
    root.append(display,calculate,result);
  } else if (app.id === "settings") {
    status.textContent = "Settings are provided by the React settings application."; 
  } else if (app.id === "about") {
    const details = document.createElement("pre");
    details.textContent = ["SparkOS","React + TypeScript platform","Runtime: native","Rendering: React","Build: Vite"].join("\n");
    root.append(details);
  } else if (app.id === "taskmanager" || app.id === "monitor") {
    const refresh = document.createElement("button"); refresh.type="button"; refresh.textContent="Refresh";
    const list = document.createElement("div");
    const render = () => {
      list.replaceChildren();
      document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell").forEach(win => {
        const row=document.createElement("p");row.textContent=(win.querySelector(".window-title-text")?.textContent||"Window")+" · "+(win.classList.contains("is-minimized")?"Minimized":"Running");list.append(row);
      });
    };
    refresh.addEventListener("click",render);root.append(refresh,list);render();
  } else if (app.id === "calendar") {
    const date = document.createElement("input"); date.type="date"; date.value=new Date().toISOString().slice(0,10);root.append(date);
  } else {
    const info=document.createElement("p");
    info.textContent=app.id==="unkernel"?"The Linux integration is being rebuilt as a native SparkOS service.": "This application now opens through the TypeScript runtime. Its full feature implementation is the next migration step.";
    root.append(info);
  }
  const win = createWindow(name,root);
  if (win) win.dataset.webosAppId = app.id;
  if (win) mountTitlebarGlyph(win,app.id);
  return win;
}

export function installAppRuntime() {
  installAppCompatibility();
  window.WebOSIsolatedApps = { launch: (app, argument) => launchIsolatedJavaScriptApp(app, argument, createWindow, WebOSAppClient) };
  const register = (definition: AppDefinition) => {
    if (!definition || typeof definition.id !== "string" || !definition.id.trim()) throw new TypeError("App registration requires a valid id.");
    const id=definition.id.trim();
    if (builtInIds.has(id)) throw new Error("The application ID is reserved by a built-in SparkOS app: " + id);
    appDefinitions.set(id,Object.freeze({...definition,id}));
    if (definition.builtin) builtInIds.add(id);
    publishApps();
  };
  nativeApps.forEach(app => {
    if (!appDefinitions.has(app.id)) { appDefinitions.set(app.id,Object.freeze(app)); builtInIds.add(app.id); }
  });
  const all = () => [...appDefinitions.values()].map(app => ({...app,builtin:builtInIds.has(app.id)}));
  const render = () => publishApps();
  const isBuiltin = (id:string) => builtInIds.has(String(id));
  const unregister = (id:string) => {
    const appId=String(id);
    if (isBuiltin(appId) || !appDefinitions.has(appId)) return false;
    windowsForApp(appId).forEach(win=>win.querySelector<HTMLButtonElement>(".win-btn.close")?.click());
    appDefinitions.delete(appId);publishApps();return true;
  };
  const launch = (id:string,argument?:unknown):unknown => {
    const appId=String(id),definition=appDefinitions.get(appId);
    if (!definition) { console.warn("[WebOS] Unknown application:",appId); return null; }
    const existing=windowsForApp(appId)[0];
    if (existing) { focusExisting(existing); return existing; }
    const pending=inFlightLaunches.get(appId);
    if (pending) return pending;
    try {
      const result=createNativeAppWindow(definition,argument);
      const finish=(win:HTMLElement|null)=>{
        if(!win)throw new Error("The native window manager could not create an application window.");
        win.dataset.webosAppId=appId;
        mountTitlebarGlyph(win,appId);
        window.dispatchEvent(new CustomEvent("webos:windows-changed"));
        return win;
      };
      if(result instanceof Promise){
        const task=Promise.resolve(result).then(finish).catch(error=>{showLaunchError(String(definition.name||appId),error);return null;}).finally(()=>inFlightLaunches.delete(appId));
        inFlightLaunches.set(appId,task);
        return task;
      }
      return finish(result);
    } catch(error) { showLaunchError(String(definition.name||appId),error);return null; }
  };
  const exportManifest=()=>manifestFromApps();
  const downloadManifest=()=>{
    const data=exportManifest(),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"})),anchor=document.createElement("a");
    anchor.href=url;anchor.download="webos-app-registry.json";anchor.click();window.setTimeout(()=>URL.revokeObjectURL(url),1200);return data;
  };
  const validateManifest=(data:unknown):AppDefinition[]=>{
    if(!data||typeof data!=="object"||!("format" in data)||data.format!=="webos-app-registry-manifest"||!("version" in data)||data.version!==1||!("apps" in data)||!Array.isArray(data.apps))throw new TypeError("Unsupported SparkOS app registry manifest.");
    if(data.apps.length>500)throw new RangeError("Manifest contains too many app records.");
    const ids=new Set<string>();
    return data.apps.map((value:unknown)=>{
      if(!value||typeof value!=="object")throw new TypeError("Invalid app record.");
      const app=value as Record<string,unknown>,id=String(app.id||"").trim();
      if(!/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(id)||ids.has(id))throw new TypeError("Invalid or duplicate app ID: "+id);
      ids.add(id);
      return {id,name:String(app.name||id).slice(0,80),description:String(app.description||"").slice(0,500),icon:String(app.icon||"▣").slice(0,8),dock:!!app.dock,version:String(app.version||"1.0.0"),builtin:false};
    });
  };
  applyDesktopPreferences();
  window.createWindow=createWindow;
  window.focusWindow=focusWindow;
  window.setWindowMaximized=setWindowMaximized;
  window.WebOSAppRegistry=Object.freeze({all,register,launch,render,unregister,isBuiltin,exportManifest,downloadManifest,validateManifest,restoreWindows:restoreSavedWindows});
  publishApps();
  window.addEventListener("webos:windows-changed", saveWindowState);
  window.addEventListener("beforeunload", saveWindowState);
}
