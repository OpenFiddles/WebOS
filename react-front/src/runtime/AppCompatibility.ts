import * as FS from "../files/FilesystemService";

type PermissionState = "granted" | "denied" | "prompt";
type PermissionRecord = { appId: string; permission: string; state: PermissionState };
type PermissionPromptRequest = {
  appId: string;
  permission: string;
  reason: string;
  resolve: (allowed: boolean) => void;
};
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
    const accepted = await new Promise<boolean>((resolve, reject) => {
      const detail: PermissionPromptRequest = { appId, permission, reason, resolve };
      window.dispatchEvent(new CustomEvent<PermissionPromptRequest>("webos:permission-request", { detail }));
      // The mounted desktop prompt owns the decision. No browser-native confirmation is used.
      if (!window.WebOSPermissionPromptReady) reject(new Error("SparkOS permission UI is unavailable."));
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
  window.dispatchEvent(new CustomEvent("webos:notification", { detail: { title, message, ...options } }));
  if (options.desktop === true) return desktopNotify(title, message);
  return true;
};
const fileSystemBridge = {
  read: FS.read, list: FS.list, putText: FS.writeText, writeText: FS.writeText, readBinary: FS.readBinary,
  async putBinary(path: string, bytes: ArrayBuffer | Uint8Array | Blob, mimeType = "application/octet-stream") { await FS.writeBinary(path, bytes instanceof Blob ? bytes : new Blob([bytes], { type: mimeType }), mimeType); },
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
  readonly notifications: any;
  readonly network: any;
  constructor(appId: string) {
    this.appId = appId;
    const requirePermission = (permission: string, reason?: string) => permissionService.request(this.appId, permission, reason);
    this.permissions = Object.freeze({ request: requirePermission, query: (permission: string) => queryPermission(this.appId, permission), revoke: (permission: string) => permissionService.revoke(this.appId, permission) });
    this.filesystem = Object.freeze({
      list: async (path = "/") => { await requirePermission("filesystem.read"); return FS.list(path); },
      read: async (path: string) => { await requirePermission("filesystem.read"); return FS.read(path); },
      readBinary: async (path: string) => { await requirePermission("filesystem.read"); return FS.readBinary(path); },
      writeText: async (path: string, value: string) => { await requirePermission("filesystem.write"); return FS.writeText(path, value); },
      writeBinary: async (path: string, value: ArrayBuffer | Uint8Array | Blob) => { await requirePermission("filesystem.write"); return FS.writeBinary(path, value); },
      remove: async (path: string) => { await requirePermission("filesystem.delete"); return FS.remove(path); }
    });
    this.windows = Object.freeze({ create: (title: string, content: string | HTMLElement) => window.createWindow?.(title, content) || null });
    this.ui = Object.freeze({ createElement: (tag: string, options: Record<string, unknown> = {}, children: Array<string | HTMLElement> = []) => {
      if (!/^(div|section|article|header|footer|main|p|span|button|input|textarea|pre|code|ul|ol|li|label|h[1-6])$/.test(tag)) throw new Error("Unsupported UI element.");
      const node = document.createElement(tag);
      if (typeof options.className === "string") node.className = options.className;
      if (typeof options.text === "string") node.textContent = options.text;
      for (const [key,value] of Object.entries(options)) if (key !== "className" && key !== "text" && !key.startsWith("on") && (typeof value === "string" || typeof value === "number")) node.setAttribute(key, String(value));
      children.forEach(child => node.append(child instanceof HTMLElement ? child : document.createTextNode(child)));
      return node;
    }});
    this.clipboard = Object.freeze({ readText: async () => { await requirePermission("clipboard.read"); if(!navigator.clipboard?.readText)throw new Error("Clipboard read is unavailable.");return navigator.clipboard.readText(); }, writeText: async (value: string) => { await requirePermission("clipboard.write"); if(!navigator.clipboard?.writeText)throw new Error("Clipboard write is unavailable.");return navigator.clipboard.writeText(String(value)); } });
    this.geolocation = Object.freeze({ getCurrentPosition: async (options?: PositionOptions) => { await requirePermission("location"); if(!navigator.geolocation)throw new Error("Geolocation is unavailable.");return new Promise<GeolocationPosition>((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,options)); } });
    this.system = Object.freeze({ getInfo: systemInfo, capabilities });
    this.hardware = hardwareService;
    this.storage = storageService;
    this.processes = processService;
    this.notifications = Object.freeze({ notify, requestPermission: requestDesktopPermission });
    this.network = Object.freeze({ online: () => navigator.onLine });
  }
}
