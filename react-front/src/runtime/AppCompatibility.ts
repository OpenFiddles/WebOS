import * as FS from "../files/FilesystemService";

type PermissionState = "granted" | "denied" | "prompt";
type PermissionRecord = { appId: string; permission: string; state: PermissionState };

declare global {
  interface Window {
    WebOSPermissionPromptReady?: boolean;
    WebOSPermissions?: {
      request: (appId: string, permission: string, reason?: string) => Promise<boolean>;
      query: (appId: string, permission: string) => PermissionState;
      revoke: (appId: string, permission: string) => boolean;
      list: (appId?: string) => PermissionRecord[];
    };
    WebOSFileSystem?: {
      read: typeof FS.read; list: typeof FS.list; putText: typeof FS.writeText; writeText: typeof FS.writeText;
      readBinary: typeof FS.readBinary; putBinary: (path: string, bytes: ArrayBuffer | Uint8Array | Blob, mimeType?: string) => Promise<void>;
      makeDirectory: typeof FS.makeDirectory; remove: typeof FS.remove; copy: typeof FS.copy; move: typeof FS.move;
      exists: (path: string) => Promise<boolean>;
    };
    WebOSAppStorage?: {
      get: (appId: string, key: string) => Promise<unknown>;
      set: (appId: string, key: string, value: unknown) => Promise<unknown>;
      delete: (appId: string, key: string) => Promise<boolean>;
      keys: (appId: string) => Promise<string[]>;
      clear: (appId: string) => Promise<void>;
      estimate: (appId: string) => Promise<{ usage: number; quota: number | null }>;
    };
    WebOSNotifications?: { notify: (title: string, message: string, options?: Record<string, unknown>) => Promise<boolean>; open?: () => void; all?: () => unknown[]; clear?: () => void; requestDesktopPermission?: () => Promise<string>; desktopNotify?: (title: string, message: string) => boolean };
    createWindow?: (title: string, content: string | HTMLElement) => HTMLElement | null;
  }
}

const activeProfile = () => (localStorage.getItem("webos-current-user") || "default").replace(/[^a-z0-9_-]/gi, "") || "default";
const permissionKey = (appId: string, permission: string) => "webos-permission:" + activeProfile() + ":" + appId + ":" + permission;
const queryPermission = (appId: string, permission: string): PermissionState => {
  const value = localStorage.getItem(permissionKey(appId, permission));
  return value === "granted" || value === "denied" ? value : "prompt";
};
const grantPermission = (appId: string, permission: string) => localStorage.setItem(permissionKey(appId, permission), "granted");
const permissionService = {
  query: queryPermission,
  async request(appId: string, permission: string, reason = "") {
    if (queryPermission(appId, permission) === "granted") return true;
    if (!window.WebOSPermissionPromptReady) {
      throw new Error("SparkOS permission UI is unavailable. The request was not granted.");
    }
    const accepted = await new Promise<boolean>(resolve => {
      window.dispatchEvent(new CustomEvent("webos:permission-request", {
        detail: { appId, permission, reason, resolve }
      }));
    });
    if (!accepted) {
      localStorage.setItem(permissionKey(appId, permission), "denied");
      throw new Error("Permission denied: " + permission);
    }
    grantPermission(appId, permission);
    return true;
  },
  revoke(appId: string, permission: string) { localStorage.removeItem(permissionKey(appId, permission)); return true; },
  list(appId?: string): PermissionRecord[] {
    const prefix = "webos-permission:" + activeProfile() + ":";
    const records: PermissionRecord[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const parts = key.slice(prefix.length).split(":");
      if (appId && parts[0] !== appId) continue;
      const state = localStorage.getItem(key);
      records.push({ appId: parts[0] || "", permission: parts.slice(1).join(":"), state: state === "granted" || state === "denied" ? state : "prompt" });
    }
    return records;
  }
};

const appStoragePrefix = (appId: string) => "webos-app-data:" + activeProfile() + ":" + appId + ":";
const appStorage = {
  async get(appId: string, key: string) { const value = localStorage.getItem(appStoragePrefix(appId) + key); return value === null ? null : JSON.parse(value); },
  async set(appId: string, key: string, value: unknown) { localStorage.setItem(appStoragePrefix(appId) + key, JSON.stringify(value)); return value; },
  async delete(appId: string, key: string) { localStorage.removeItem(appStoragePrefix(appId) + key); return true; },
  async keys(appId: string) { const prefix = appStoragePrefix(appId), keys: string[] = []; for (let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith(prefix))keys.push(key.slice(prefix.length));}return keys; },
  async clear(appId: string) { for (const key of await this.keys(appId)) localStorage.removeItem(appStoragePrefix(appId) + key); },
  async estimate(appId: string) { const keys = await this.keys(appId); let usage = 0; for (const key of keys) usage += new Blob([JSON.stringify(await this.get(appId,key))]).size; return { usage, quota: null }; }
};

const processes = new Map<string, Record<string, unknown>>();
const processService = {
  register(info: Record<string, unknown>) { const id = String(info.id || "task-" + Date.now()); const item = { ...info, id, startedAt: Date.now() }; processes.set(id,item); window.dispatchEvent(new CustomEvent("webos:processes-changed")); return { ...item, end: () => { processes.delete(id); window.dispatchEvent(new CustomEvent("webos:processes-changed")); } }; },
  list() { return [...processes.values()]; },
  subscribe(callback: (items: Record<string, unknown>[]) => void) { const listener=()=>callback([...processes.values()]);window.addEventListener("webos:processes-changed",listener);return()=>window.removeEventListener("webos:processes-changed",listener); }
};

const systemInfo = () => ({ name: "SparkOS", version: "2.0", runtime: "React + TypeScript", platform: navigator.platform || "browser", userAgent: navigator.userAgent, formFactor: document.body.dataset.webosFormFactor || "desktop", profile: activeProfile() });
const capabilities = () => {
  const nav = navigator as any;
  return { indexedDB: !!window.indexedDB, serviceWorker: "serviceWorker" in navigator, webAssembly: typeof WebAssembly !== "undefined", webGPU: !!nav.gpu, webUSB: !!nav.usb, webSerial: !!nav.serial, webHID: !!nav.hid, bluetooth: !!nav.bluetooth, camera: !!navigator.mediaDevices?.getUserMedia, geolocation: !!navigator.geolocation, clipboard: !!navigator.clipboard };
};
const storageService = {
  estimate: () => (navigator as any).storage?.estimate?.() || Promise.resolve(null),
  persist: () => (navigator as any).storage?.persist?.() || Promise.resolve(false),
  openPrivateRoot: () => (navigator as any).storage?.getDirectory?.() || Promise.reject(new Error("Origin Private File System is unavailable."))
};
const hardwareService = {
  capabilities,
  async gpuInfo() { const adapter = await (navigator as any).gpu?.requestAdapter?.(); return adapter ? { supported: true, features: [...adapter.features] } : { supported: false }; },
  async codecSupport(kind: "audio" | "video", config: Record<string, unknown>) { const media = (navigator as any).mediaCapabilities; if (!media) return { supported: false }; return kind === "audio" ? media.decodingInfo({ type: "file", audio: config }) : media.decodingInfo({ type: "file", video: config }); }
};
const requestDesktopPermission = async () => {
  if (typeof Notification === "undefined") return "unsupported";
  return Notification.requestPermission();
};
const desktopNotify = (title: string, message: string) => {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  new Notification(String(title || "SparkOS"), { body: String(message || "") });
  return true;
};
const notify = async (title: string, message: string, options: Record<string, unknown> = {}) => {
  window.dispatchEvent(new CustomEvent("webos:notification", { detail: { title, message, options } }));
  if (options.desktop === true) return desktopNotify(title, message);
  return true;
};
const toBlob = (data: ArrayBuffer | Uint8Array | Blob, mimeType = "application/octet-stream") => {
  if (data instanceof Blob) return data;
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  const copy = new Uint8Array(bytes.byteLength); copy.set(bytes);
  return new Blob([copy.buffer], { type: mimeType });
};
const fileSystemBridge = {
  read: FS.read, list: FS.list, putText: FS.writeText, writeText: FS.writeText, readBinary: FS.readBinary,
  async putBinary(path: string, bytes: ArrayBuffer | Uint8Array | Blob, mimeType = "application/octet-stream") { await FS.writeBinary(path,toBlob(bytes,mimeType),mimeType); },
  makeDirectory: FS.makeDirectory, remove: FS.remove, copy: FS.copy, move: FS.move,
  async exists(path: string) { return !!(await FS.read(path)); }
};

export function installAppCompatibility() {
  window.WebOSPermissions = permissionService;
  window.WebOSFileSystem = fileSystemBridge;
  window.WebOSAppStorage = appStorage;
  window.WebOSNotifications = { notify, requestDesktopPermission, desktopNotify };
  (window as any).WebOS = {
    ...((window as any).WebOS || {}),
    system: { getInfo: systemInfo },
    hardware: hardwareService,
    storage: storageService,
    processes: processService
  };
  (window as any).WebOSAppClient = WebOSAppClient;
}

export class WebOSAppClient {
  readonly appId: string;
  readonly permissions: any;
  readonly filesystem: any;
  readonly windows: any;
  readonly ui: any;
  readonly clipboard: any;
  readonly geolocation: any;
  readonly system: any;
  readonly hardware: any;
  readonly storage: any;
  readonly processes: any;
  readonly network: any;
  readonly notifications: any;

  constructor(appId: string) {
    this.appId = appId;
    const requirePermission = (permission: string, reason?: string) => permissionService.request(this.appId,permission,reason);
    this.permissions = Object.freeze({ request: requirePermission, query: (permission: string) => queryPermission(this.appId,permission), revoke: (permission: string) => permissionService.revoke(this.appId,permission) });
    this.filesystem = Object.freeze({
      list: async (path = "/") => { await requirePermission("filesystem.read"); return FS.list(path); },
      read: async (path: string) => { await requirePermission("filesystem.read"); return FS.read(path); },
      readBinary: async (path: string) => { await requirePermission("filesystem.read"); return FS.readBinary(path); },
      writeText: async (path: string, value: string) => { await requirePermission("filesystem.write"); return FS.writeText(path,value); },
      writeBinary: async (path: string, value: ArrayBuffer | Uint8Array | Blob, mimeType?: string) => { await requirePermission("filesystem.write"); return FS.writeBinary(path,toBlob(value,mimeType),mimeType); },
      makeDirectory: async (path: string) => { await requirePermission("filesystem.write"); return FS.makeDirectory(path); },
      remove: async (path: string) => { await requirePermission("filesystem.delete"); return FS.remove(path); },
      copy: async (from: string, to: string) => { await requirePermission("filesystem.write"); return FS.copy(from,to); },
      move: async (from: string, to: string) => { await requirePermission("filesystem.write"); return FS.move(from,to); },
      exists: async (path: string) => { await requirePermission("filesystem.read"); return !!(await FS.read(path)); }
    });
    this.windows = Object.freeze({ create: (title: string, content: string | HTMLElement) => { if (!window.createWindow) throw new Error("Window manager is not ready."); return window.createWindow(title,content); }, focus: (win: HTMLElement) => window.focusWindow?.(win) });
    this.ui = Object.freeze({ createElement: (tag: string, options: Record<string, unknown> = {}, children: Array<string | HTMLElement> = []) => { if (!/^(div|section|article|header|footer|main|p|span|button|input|textarea|pre|code|ul|ol|li|label|h[1-6])$/.test(tag)) throw new Error("Unsupported UI element."); const node=document.createElement(tag); if(typeof options.className==="string")node.className=options.className;if(typeof options.text==="string")node.textContent=options.text;for(const [key,value] of Object.entries(options)){if(key==="className"||key==="text"||key.startsWith("on"))continue;if(typeof value==="string"||typeof value==="number")node.setAttribute(key,String(value));}children.forEach(child=>node.append(child instanceof HTMLElement?child:document.createTextNode(child)));return node; } });
    this.clipboard = Object.freeze({ readText: async () => { await requirePermission("clipboard.read"); if(!navigator.clipboard?.readText)throw new Error("Clipboard read is unavailable.");return navigator.clipboard.readText(); }, writeText: async (value: string) => { await requirePermission("clipboard.write"); if(!navigator.clipboard?.writeText)throw new Error("Clipboard write is unavailable.");return navigator.clipboard.writeText(String(value)); } });
    this.geolocation = Object.freeze({ getCurrentPosition: async (options?: PositionOptions) => { await requirePermission("location"); if(!navigator.geolocation)throw new Error("Geolocation is unavailable.");return new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,options)); } });
    this.system = Object.freeze({ getInfo: systemInfo, capabilities });
    const nav = navigator as any;
    this.hardware = Object.freeze({
      capabilities,
      requestUSB: async (filters: unknown[]) => { if(!nav.usb?.requestDevice)throw new Error("WebUSB is unavailable.");const device=await nav.usb.requestDevice({filters});grantPermission(this.appId,"hardware.usb");return device; },
      requestSerial: async (options?: unknown) => { if(!nav.serial?.requestPort)throw new Error("Web Serial is unavailable.");const port=await nav.serial.requestPort(options);grantPermission(this.appId,"hardware.serial");return port; },
      requestHID: async (filters: unknown[]) => { if(!nav.hid?.requestDevice)throw new Error("WebHID is unavailable.");const devices=await nav.hid.requestDevice({filters});grantPermission(this.appId,"hardware.hid");return devices; },
      requestBluetooth: async (options?: unknown) => { if(!nav.bluetooth?.requestDevice)throw new Error("Web Bluetooth is unavailable.");const device=await nav.bluetooth.requestDevice(options);grantPermission(this.appId,"hardware.bluetooth");return device; },
      requestGPU: async () => { if(!nav.gpu?.requestAdapter)throw new Error("WebGPU is unavailable.");const adapter=await nav.gpu.requestAdapter();grantPermission(this.appId,"hardware.gpu");return adapter; },
      gpuInfo: hardwareService.gpuInfo,
      codecSupport: hardwareService.codecSupport,
      requestXR: async (mode: string, options?: unknown) => { if(!nav.xr?.requestSession)throw new Error("WebXR is unavailable.");const session=await nav.xr.requestSession(mode,options);grantPermission(this.appId,"hardware.xr");return session; }
    });
    this.storage = Object.freeze({
      app: Object.freeze({ get: async (key: string) => { await requirePermission("storage.app");return appStorage.get(this.appId,key); }, set: async (key: string,value: unknown) => { await requirePermission("storage.app");return appStorage.set(this.appId,key,value); }, delete: async (key: string) => { await requirePermission("storage.app");return appStorage.delete(this.appId,key); }, keys: async () => { await requirePermission("storage.app");return appStorage.keys(this.appId); }, clear: async () => { await requirePermission("storage.app");return appStorage.clear(this.appId); }, estimate: async () => { await requirePermission("storage.app");return appStorage.estimate(this.appId); } }),
      estimate: storageService.estimate,
      persist: async () => { await requirePermission("storage.persist");return storageService.persist(); },
      openPrivateRoot: async () => { await requirePermission("storage.opfs");return storageService.openPrivateRoot(); }
    });
    this.processes = Object.freeze({ register: (info: Record<string, unknown>) => processService.register({ ...info, id: this.appId + ":" + String(info.id || "task-" + Date.now()), detail: "App: " + this.appId }), list: processService.list, subscribe: processService.subscribe });
    this.network = Object.freeze({
      isOnline: () => navigator.onLine,
      onChange: (callback: (state: { online: boolean }) => void) => { const online=()=>callback({online:true}),offline=()=>callback({online:false});window.addEventListener("online",online);window.addEventListener("offline",offline);return()=>{window.removeEventListener("online",online);window.removeEventListener("offline",offline);}; },
      resolve: async (hostname: string) => { await requirePermission("network.resolve");const response=await fetch("/api/network/v1/resolve",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",cache:"no-store",body:JSON.stringify({hostname})});const result=await response.json().catch(()=>({}));if(!response.ok||!result.ok)throw new Error(result.message||"SparkOS DNS resolution failed.");return result; }
    });
    this.notifications = Object.freeze({ notify: async (title: string,message: string,options?: Record<string, unknown>) => { await requirePermission("notifications");return notify(title,message,options); } });
  }
  fs() {
    const fs = window.WebOSFileSystem;
    if (!fs) throw new Error("SparkOS filesystem is unavailable.");
    const require = (permission: string) => this.require(permission);
    return {
      list: async (path = "/") => { await require("filesystem.read"); return fs.list(path); },
      read: async (path: string) => { await require("filesystem.read"); return fs.read(path); },
      readBinary: async (path: string) => { await require("filesystem.read"); return fs.readBinary(path); },
      putText: async (path: string, value: string) => { await require("filesystem.write"); return fs.putText(path,value); },
      writeText: async (path: string, value: string) => { await require("filesystem.write"); return fs.writeText(path,value); },
      putBinary: async (path: string, value: ArrayBuffer | Uint8Array | Blob, mimeType?: string) => { await require("filesystem.write"); return fs.putBinary(path,value,mimeType); },
      makeDirectory: async (path: string) => { await require("filesystem.write"); return fs.makeDirectory(path); },
      remove: async (path: string) => { await require("filesystem.delete"); return fs.remove(path); },
      copy: async (from: string, to: string) => { await require("filesystem.write"); return fs.copy(from,to); },
      move: async (from: string, to: string) => { await require("filesystem.write"); return fs.move(from,to); },
      exists: async (path: string) => { await require("filesystem.read"); return fs.exists(path); }
    };
  }
  require(permission: string, reason?: string) { return permissionService.request(this.appId,permission,reason); }
  requestPermission(permission: string, reason?: string) { return this.require(permission,reason); }
  getPermissionState(permission: string) { return queryPermission(this.appId,permission); }
  async read(path: string) { await this.require("filesystem.read"); return this.fs().read(path); }
  async putText(path: string, content: string) { await this.require("filesystem.write"); return this.fs().putText(path,content); }
  async notify(title: string,message: string,options?: Record<string, unknown>) { return this.notifications.notify(title,message,options); }
  async getCurrentPosition(options?: PositionOptions) { return this.geolocation.getCurrentPosition(options); }
}
