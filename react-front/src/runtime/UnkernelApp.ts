import { requestUnkernelAccess, createUnkernelMount } from "./UnkernelWebOSMount";
import { type KernelComponentId } from "./KernelAPI";
import { LinuxDisplayBridge } from "./LinuxDisplayBridge";
import "./KernelAPI";

type TerminalInstance = {
  open: (element: HTMLElement) => void;
  loadAddon: (addon: unknown) => void;
  writeln: (value: string) => void;
  write: (value: Uint8Array | string) => void;
  onData: (callback: (data: string) => void) => void;
  focus: () => void;
  dispose: () => void;
};
type KernelInstance = {
  write: (value: string) => void;
  onOutput: (callback: (bytes: Uint8Array) => void) => void;
  exited: Promise<{kind?: string;code?: number}>;
  stats?: () => unknown;
  sync?: () => Promise<void>;
  exec?: (command: string, args?: string[]) => Promise<{stdout?: string | Uint8Array}>;
};
type UnkernelConfig = { cpus: number; memoryMiB: number; network: boolean; worker: boolean; jit: boolean; graphics: boolean; vulkan: boolean; wayland: boolean; wispServers: string };
declare global {
  interface Window {
    WebOSUnkernelRuntime?: Record<string, unknown> | null;
    WebOSUnkernelRuntimes?: Map<string, Record<string, unknown>>;
    WebOS?: { processes?: { register?: (info: Record<string, unknown>) => { end?: () => void } } };
  }
}
const TERMINAL_URL = "https://esm.sh/@xterm/xterm@5.5.0";
const FIT_URL = "https://esm.sh/@xterm/addon-fit@0.10.0";
const DEFAULT_WISP = "wss://flareos-wisp-relay.openfiddles.workers.dev/wisp/";
const CONFIG_KEY = "webos-unkernel-settings";
const RELEASE_STORAGE_KEY = "webos-unkernel-release";
const RELEASE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_RELEASE: UnkernelRelease = {
  tag: "v0.3.0-261208-e33fa0c",
  version: "0.3.0-261208-e33fa0c",
  distroUrl: "https://mirror.unkernel.dev/github/pithings/unkernel/releases/download/v0.3.0-261208-e33fa0c/debian.erofs",
  fallbackDistroUrl: "https://github.com/pithings/unkernel/releases/download/v0.3.0-261208-e33fa0c/debian.erofs",
  distroSize: null,
  checkedAt: 0
};
const DEFAULT_CONFIG: UnkernelConfig = { cpus: 1, memoryMiB: 768, network: true, worker: true, jit: true, graphics: true, vulkan: true, wayland: true, wispServers: DEFAULT_WISP };

type UnkernelRelease = { tag: string; version: string; distroUrl: string; fallbackDistroUrl?: string; distroSize: number | null; checkedAt: number };

function readCachedUnkernelRelease(): UnkernelRelease | null {
  try {
    const value = JSON.parse(localStorage.getItem(RELEASE_STORAGE_KEY) || "null") as Partial<UnkernelRelease> | null;
    if (!value || typeof value.tag !== "string" || typeof value.version !== "string" || typeof value.distroUrl !== "string") return null;
    return { tag: value.tag, version: value.version, distroUrl: value.distroUrl, fallbackDistroUrl: typeof value.fallbackDistroUrl === "string" ? value.fallbackDistroUrl : "https://github.com/pithings/unkernel/releases/download/" + value.tag + "/debian.erofs", distroSize: Number(value.distroSize) > 0 ? Number(value.distroSize) : null, checkedAt: Number(value.checkedAt) || 0 };
  } catch { return null; }
}

async function resolveUnkernelRelease(): Promise<UnkernelRelease> {
  const cached = readCachedUnkernelRelease();
  if (cached && Date.now() - cached.checkedAt < RELEASE_CHECK_INTERVAL_MS) return cached;
  try {
    const response = await fetch("https://api.github.com/repos/pithings/unkernel/releases/latest", {
      headers: { Accept: "application/vnd.github+json" }, cache: "no-store", signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error("GitHub release check returned HTTP " + response.status);
    const release = await response.json();
    const tag = String(release.tag_name || "");
    const version = tag.replace(/^v/, "");
    if (!/^\d+\.\d+\.\d+-\d{6}-[a-f0-9]+$/i.test(version)) throw new Error("Unrecognized Unkernel release tag: " + tag);
    const asset = Array.isArray(release.assets) ? release.assets.find((item: { name?: string }) => item.name === "debian.erofs") : null;
    const resolved: UnkernelRelease = {
      tag, version,
      distroUrl: "https://mirror.unkernel.dev/github/pithings/unkernel/releases/download/" + tag + "/debian.erofs",
      fallbackDistroUrl: typeof asset?.browser_download_url === "string" && asset.browser_download_url.startsWith("https://github.com/pithings/unkernel/releases/download/") ? asset.browser_download_url : "https://github.com/pithings/unkernel/releases/download/" + tag + "/debian.erofs",
      distroSize: Number(asset?.size) > 0 ? Number(asset.size) : null,
      checkedAt: Date.now()
    };
    try { localStorage.setItem(RELEASE_STORAGE_KEY, JSON.stringify(resolved)); } catch { /* The release can still be used for this session. */ }
    return resolved;
  } catch (error) {
    if (cached) return cached;
    console.warn("[SparkOS] Unkernel release check failed; using bundled fallback.", error);
    return DEFAULT_RELEASE;
  }
}

async function getCachedUnkernelDistro(release: UnkernelRelease, onProgress?: (received: number, total: number) => void): Promise<string> {
  const storage = navigator.storage;
  if (!storage?.getDirectory) throw new Error("This browser does not support persistent OPFS storage for the Debian image.");
  try { await storage.persist?.(); } catch { /* OPFS remains usable if persistence cannot be granted. */ }
  const directory = await storage.getDirectory();
  const fileName = "unkernel-debian-" + release.version.replace(/[^a-z0-9.-]/gi, "_") + ".erofs";
  let handle: FileSystemFileHandle;
  try {
    handle = await directory.getFileHandle(fileName);
    const cachedFile = await handle.getFile();
    if (cachedFile.size > 0 && (!release.distroSize || cachedFile.size === release.distroSize)) return URL.createObjectURL(cachedFile);
    await directory.removeEntry(fileName);
  } catch { /* No valid cached image; download it below. */ }
  handle = await directory.getFileHandle(fileName, { create: true });
  const proxyUrl = "https://unkernel-debian-proxy.openfiddles.workers.dev/v1/debian/" + release.tag;
  const downloadUrls = [...new Set([proxyUrl, release.distroUrl].filter(Boolean))];
  let response: Response | null = null;
  const downloadErrors: string[] = [];
  for (const url of downloadUrls) {
    try {
      const candidate = await fetch(url, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(180000) });
      if (!candidate.ok) throw new Error("HTTP " + candidate.status);
      if (!candidate.body) throw new Error("No download stream was provided");
      response = candidate;
      break;
    } catch (error) {
      downloadErrors.push(new URL(url).hostname + ": " + (error instanceof Error ? error.message : String(error)));
    }
  }
  if (!response?.body) {
    await directory.removeEntry(fileName).catch(() => undefined);
    throw new Error("Debian image download failed from all sources (" + downloadErrors.join("; ") + ").");
  }
  const writable = await handle.createWritable({ keepExistingData: false });
  const reader = response.body.getReader();
  let received = 0, lastPercent = -1;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (!chunk.value) continue;
      await writable.write(chunk.value);
      received += chunk.value.byteLength;
      const total = release.distroSize || Number(response.headers.get("content-length")) || 0;
      if (onProgress && total > 0) {
        const percent = Math.min(100, Math.floor(received / total * 100));
        if (percent !== lastPercent) { lastPercent = percent; onProgress(received, total); }
      }
    }
    await writable.close();
  } catch (error) {
    try { await writable.abort(); } catch { /* Ignore partial-file cleanup errors. */ }
    await directory.removeEntry(fileName).catch(() => undefined);
    throw error;
  }
  const file = await handle.getFile();
  if (!file.size || (release.distroSize && file.size !== release.distroSize)) {
    await directory.removeEntry(fileName).catch(() => undefined);
    throw new Error("Downloaded Debian image size did not match the release metadata.");
  }
  return URL.createObjectURL(file);
}
const DEBIAN_HTTP_ROUTES: Record<string, string> = {
  "deb.debian.org": "https://deb.debian.org",
  "security.debian.org": "https://security.debian.org",
  "ftp.debian.org": "https://ftp.debian.org"
};
function readConfig(storageKey = CONFIG_KEY): UnkernelConfig {
  try { return { ...DEFAULT_CONFIG, ...JSON.parse(localStorage.getItem(storageKey) || "{}") }; }
  catch { return { ...DEFAULT_CONFIG }; }
}
function appendStyle() {
  if (document.getElementById("webos-unkernel-xterm-css")) return;
  const link = document.createElement("link");
  link.id = "webos-unkernel-xterm-css";
  link.rel = "stylesheet";
  link.href = "https://cdn.jsdelivr.net/npm/@xterm/xterm@5.5.0/css/xterm.css";
  document.head.append(link);
}
async function resolveWithDoH(hostname: string): Promise<string> {
  const resolvers = [
    "https://dns.google/resolve?name=" + encodeURIComponent(hostname) + "&type=A",
    "https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(hostname) + "&type=A"
  ];
  let lastError: unknown;
  for (const endpoint of resolvers) {
    try {
      const response = await fetch(endpoint, { headers: { Accept: "application/dns-json" }, cache: "no-store", signal: AbortSignal.timeout(7000) });
      if (!response.ok) throw new Error("DNS resolver returned HTTP " + response.status);
      const answer = await response.json();
      if (answer.Status !== 0) throw new Error("DNS lookup failed for " + hostname + " (status " + answer.Status + ")");
      const record = (answer.Answer || []).find((item: { type: number; data: string }) => item.type === 1 && /^(?:\d{1,3}\.){3}\d{1,3}$/.test(item.data));
      if (record) return record.data;
      throw new Error("No IPv4 address was returned for " + hostname);
    } catch (error) { lastError = error; }
  }
  throw new Error(lastError instanceof Error ? lastError.message : "DNS-over-HTTPS failed.");
}
async function resolveIPv4(hostname: string): Promise<string> {
  const name = String(hostname || "").trim().toLowerCase().replace(/\.$/, "");
  if (!name || name.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) throw new Error("Invalid DNS hostname: " + name);
  try {
    const response = await fetch("/api/network/v1/resolve", {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
      cache: "no-store", body: JSON.stringify({ hostname: name }), signal: AbortSignal.timeout(7000)
    });
    const result = await response.json();
    if (!response.ok || !result.ok || !Array.isArray(result.addresses) || !result.addresses.length) throw new Error(result.message || "WebOS DNS service did not return an address.");
    return result.addresses[0];
  } catch (apiError) {
    try { return await resolveWithDoH(name); }
    catch (fallbackError) {
      throw new Error("DNS resolution failed for " + name + ". SparkOS API: " + (apiError instanceof Error ? apiError.message : "unavailable") + "; direct resolver: " + (fallbackError instanceof Error ? fallbackError.message : "unavailable"));
    }
  }
}
export type UnkernelLaunchOptions = { instanceId?: string; configKey?: string; persistentDisk?: boolean; name?: string };

export function getUnkernelWindowBounds(viewportWidth: number, viewportHeight: number) {
  const width = Math.max(1, Math.min(960, viewportWidth - 32));
  const height = Math.max(1, Math.min(680, viewportHeight - 96));
  return {
    width,
    height,
    left: Math.max(0, Math.round((viewportWidth - width) / 2)),
    top: Math.max(0, Math.min(64, Math.round((viewportHeight - height) / 2)))
  };
}
type DiscoveredLinuxApp = { id:string; name:string; description:string; icon:string; category:"Linux Apps"; linuxApp:true; instanceId:string; desktopFile:string; exec:string; terminal:boolean };
function parseDesktopEntries(raw:string,instanceId:string):DiscoveredLinuxApp[] {
  const records=raw.split("__SPARKOS_DESKTOP_ENTRY__").slice(1),apps:DiscoveredLinuxApp[]=[];
  for(const record of records){
    const lines=record.split(/\r?\n/),values:Record<string,string>={};let inDesktop=false;
    for(const line of lines){if(line.trim()==="[Desktop Entry]"){inDesktop=true;continue;}if(line.startsWith("[")&&line.endsWith("]")){inDesktop=false;continue;}if(!inDesktop)continue;const at=line.indexOf("=");if(at>0)values[line.slice(0,at).trim()]=line.slice(at+1).trim();}
    if(values.Type!=="Application"||!values.Name||!values.Exec||values.NoDisplay==="true"||values.Hidden==="true")continue;
    const file=(lines.find(line=>line.startsWith("__SPARKOS_FILE__="))||"").slice(17).trim();if(!file)continue;
    const id="linux-"+file.split("/").pop()!.replace(/\.desktop$/i,"").toLowerCase().replace(/[^a-z0-9._-]/g,"-");
    const exec=values.Exec.replace(/%[fFuUdDnNickvm]/g,"").replace(/\s+/g," ").trim();
    if(!exec)continue;
    apps.push({id,name:values.Name,description:values.Comment||"Linux application",icon:values.Icon||"application-x-executable",category:"Linux Apps",linuxApp:true,instanceId,desktopFile:file,exec,terminal:values.Terminal==="true"});
  }
  return apps;
}
export function launchUnkernel(createWindow: (title: string, content: HTMLElement) => HTMLElement | null, options: UnkernelLaunchOptions = {}): HTMLElement | null {
  const instanceId = options.instanceId || "default";
  const configKey = options.configKey || CONFIG_KEY;
  const guestName = options.name || "Unkernel · Debian 13";
  const root = document.createElement("section");
  root.className = "webos-unkernel";
  root.style.cssText = "display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;box-sizing:border-box;background:#171a1c;color:#e6e6e6;overflow:hidden";
  const toolbar = document.createElement("header");
  toolbar.style.cssText = "display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0;box-sizing:border-box;padding:8px 10px;background:#20262b;border-bottom:1px solid #ffffff18;font:12px system-ui";
  const state = document.createElement("span");
  state.textContent = "Loading Unkernel…";
  state.style.cssText = "flex:1 1 110px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#9ba9b5";
  const start = document.createElement("button"); start.type = "button"; start.textContent = "Restart Debian";
  const stop = document.createElement("button"); stop.type = "button"; stop.textContent = "Shut down"; stop.disabled = true;
  const settings = document.createElement("button"); settings.type = "button"; settings.textContent = "Settings";
  const diagnostics = document.createElement("button"); diagnostics.type = "button"; diagnostics.textContent = "Diagnostics";
  const terminalToggle = document.createElement("button"); terminalToggle.type = "button"; terminalToggle.textContent = "Open terminal";
  [start, stop, settings, diagnostics, terminalToggle].forEach(button => { button.style.cssText = "flex:0 1 auto;min-width:0;white-space:nowrap;border:1px solid #ffffff24;border-radius:6px;background:#303a42;color:#edf2f7;padding:6px 10px;cursor:pointer"; });
  toolbar.append(state, start, stop, diagnostics, terminalToggle, settings);
  const terminalHost = document.createElement("div");
  terminalHost.className = "webos-unkernel-terminal";
  terminalHost.style.cssText = "flex:1 1 auto;width:100%;min-width:0;min-height:0;box-sizing:border-box;padding:8px;overflow:hidden";
  terminalHost.hidden = false;
  root.append(toolbar, terminalHost);
  const win = createWindow(guestName, root);
  if (!win) return null;
  win.classList.add("UnkernelWindow");
  const initialBounds = getUnkernelWindowBounds(window.innerWidth, window.innerHeight);
  win.style.width = initialBounds.width + "px";
  win.style.height = initialBounds.height + "px";
  win.style.left = initialBounds.left + "px";
  win.style.top = initialBounds.top + "px";
  const constrainWindowToViewport = () => {
    const maxWidth = Math.max(1, window.innerWidth - 16);
    const maxHeight = Math.max(1, window.innerHeight - 96);
    const rect = win.getBoundingClientRect();
    const width = Math.min(rect.width, maxWidth);
    const height = Math.min(rect.height, maxHeight);
    win.style.width = width + "px";
    win.style.height = height + "px";
    win.style.left = Math.max(0, Math.min(Number.parseFloat(win.style.left) || 0, window.innerWidth - width - 8)) + "px";
    win.style.top = Math.max(0, Math.min(Number.parseFloat(win.style.top) || 0, window.innerHeight - height - 8)) + "px";
  };
  window.addEventListener("resize", constrainWindowToViewport);
  let vm: KernelInstance | null = null;
  let linuxDisplayBridge: LinuxDisplayBridge | null = null;
  let packageInstallInProgress = false;
  let terminal: TerminalInstance | null = null;
  let fitAddon: { fit: () => void } | null = null;
  let mount: ReturnType<typeof createUnkernelMount> | null = null;
  let task: { end?: () => void } | null = null;
  let disposed = false, starting = false, shuttingDown = false;
  let resizeObserver: ResizeObserver | null = null;
  let generation = 0;
  let distroObjectUrls: string[] = [];
  let activeUnkernelRelease: UnkernelRelease | null = null;
  let runtimeMode: "not-started" | "starting" | "worker" | "page" | "page-fallback" = "not-started";
  let workerFallbackReason: string | null = null;
  let lastStartupError: string | null = null;
  let bootStartedAt = 0;
  let phaseDurations: Record<string, number> = {};
  let graphicsStatus = { webgl2: false, webgpu: false, gl: false, gpu: false, vk: false, wayland: false };
  let outputFrame = 0;
  const outputQueue: Uint8Array[] = [];
  // The serial stream is the interactive Debian CLI. Preserve prompts, ANSI
  // control sequences, and arbitrary command output instead of filtering lines.
  // SparkOS runtime diagnostics are routed separately through say()/console.*.
  const flushOutput = () => {
    outputFrame = 0;
    if (disposed || !outputQueue.length) { outputQueue.length = 0; return; }
    const chunks = outputQueue.splice(0, outputQueue.length);
    for (const chunk of chunks) terminal?.write(chunk);
  };
  const queueOutput = (bytes: Uint8Array) => {
    if (disposed) return;
    outputQueue.push(bytes);
    if (!outputFrame) outputFrame = window.requestAnimationFrame(flushOutput);
  };
  const say = (message: string) => console.debug("[SparkOS:Unkernel]", message);
  const fit = () => { try { fitAddon?.fit(); } catch { /* Terminal may not be ready yet. */ } };
  const endTask = () => { try { task?.end?.(); } catch { /* Ignore process cleanup errors. */ } task = null; };
  const setState = (value: string, running = false) => {
    state.textContent = value;
    state.style.color = running ? "#55e69b" : "#9ba9b5";
    start.disabled = running || starting;
    stop.disabled = !running;
    window.dispatchEvent(new CustomEvent("webos:vm-state", { detail: { id: instanceId, state: value, running } }));
  };
  async function stopGuest() {
    if (!vm || shuttingDown) return;
    shuttingDown = true;
    setState("Shutting down…");
    say("[Sending poweroff to Debian…]");
    const guest = vm;
    linuxDisplayBridge?.dispose();
    linuxDisplayBridge = null;
    try {
      guest.write("poweroff\n");
      await Promise.race([guest.exited, new Promise(resolve => window.setTimeout(resolve, 6000))]);
      await guest.sync?.();
    } catch (error) { say("[Shutdown: " + (error instanceof Error ? error.message : String(error)) + "]"); }
    if (vm === guest) vm = null;
    endTask();
    shuttingDown = false;
    if (!disposed) { setState("Stopped"); say("[Guest stopped]"); }
  }
  async function boot() {
    if (starting || vm || disposed) return;
    starting = true;
    runtimeMode = "starting";
    workerFallbackReason = null;
    lastStartupError = null;
    phaseDurations = {};
    bootStartedAt = performance.now();
    const runId = ++generation;
    setState("Loading Unkernel…");
    try { terminal?.dispose(); } catch { /* Reboot releases the previous terminal instance. */ }
    terminal = null;
    fitAddon = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    terminalHost.replaceChildren();
    try {
      if (!window.isSecureContext) throw new Error("Unkernel requires HTTPS or localhost.");
      if (!navigator.storage?.getDirectory) throw new Error("This browser does not support the Origin Private File System (OPFS).");
      appendStyle();
      const releaseCheckStartedAt = performance.now();
      const release = await resolveUnkernelRelease();
      activeUnkernelRelease = release;
      phaseDurations.releaseCheckMs = Math.round(performance.now() - releaseCheckStartedAt);
      say("[Unkernel] Build " + release.tag + " · checking local Debian cache…");
      const importStartedAt = performance.now();
      const sdkUrl = "https://unpkg.com/unkernel@" + release.version + "/dist/web.mjs";
      const [sdk, xtermModule, fitModule] = await Promise.all([import(sdkUrl), import(TERMINAL_URL), import(FIT_URL)]);
      phaseDurations.moduleImportMs = Math.round(performance.now() - importStartedAt);
      if (disposed || runId !== generation) return;
      const Terminal = xtermModule.Terminal;
      const FitAddon = fitModule.FitAddon;
      const term = new Terminal({
        cursorBlink: true, convertEol: true, scrollback: 3000,
        fontFamily: 'ui-monospace, "Cascadia Code", Consolas, monospace',
        fontSize: Math.max(11, Math.min(14, Math.round(terminalHost.clientWidth / 58))), lineHeight: 1.15,
        theme: { background: "#171a1c", foreground: "#e6e6e6", cursor: "#f2f2f2", selectionBackground: "#46515d", green: "#35d07f", brightGreen: "#55e69b" }
      });
      terminal = term;
      fitAddon = new FitAddon();
      term.loadAddon(fitAddon);
      term.open(terminalHost);
      term.writeln("Unkernel · Debian GNU/Linux 13");
      term.writeln("Preparing WebAssembly runtime…");
      fit();
      resizeObserver = new ResizeObserver(fit);
      resizeObserver.observe(terminalHost);
      term.focus();
      const wasmRuntime = WebAssembly as typeof WebAssembly & { Suspending?: new (callback: (...args: unknown[]) => unknown) => unknown; promising?: (callback: (...args: unknown[]) => unknown) => (...args: unknown[]) => unknown };
      const hasJSPI = typeof wasmRuntime.Suspending === "function" && typeof wasmRuntime.promising === "function";
      if (!hasJSPI) {
        throw new Error("This browser runtime does not provide WebAssembly JSPI (WebAssembly.Suspending and WebAssembly.promising). Update Safari/iPadOS to a JSPI-capable release, or use Chrome 137+ on a supported desktop/Android device. Chrome on iPad uses the same WebKit engine as Safari, so changing browsers on iPad will not add JSPI.");
      }
      if (typeof sdk.checkSupport === "function") {
        const support = await sdk.checkSupport();
        if (!support.ok) throw new Error((support.problems || ["Required WebAssembly features are unavailable."]).join("\n"));
      }
      say("[Requesting SparkOS filesystem permissions…]");
      const access = await requestUnkernelAccess();
      if (disposed || runId !== generation) return;
      const distroStartedAt = performance.now();
      const distroUrl = await getCachedUnkernelDistro(release, (received, total) => {
        setState("Downloading Debian · " + Math.floor(received / total * 100) + "%");
      });
      distroObjectUrls.push(distroUrl);
      phaseDurations.distroReadyMs = Math.round(performance.now() - distroStartedAt);
      say("[Debian image] Ready in local OPFS · " + (release.distroSize ? Math.round(release.distroSize / 1024 / 1024) + " MiB" : "size checked"));
      if (disposed || runId !== generation) return;
      mount?.dispose();
      mount = createUnkernelMount(access);
      say("[SparkOS Explorer /Linux mounted at /mnt/webos · " + (access.remove ? "read/write/delete" : access.write ? "read/write" : "read-only") + "]");
      const config = readConfig(configKey);
      const graphicsCanvas = document.createElement("canvas");
      const webgl2Available = !!graphicsCanvas.getContext("webgl2");
      const gpuApi = (navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
      let webgpuAvailable = false;
      if (config.vulkan !== false && typeof gpuApi?.requestAdapter === "function") {
        try { webgpuAvailable = !!(await gpuApi.requestAdapter()); } catch { webgpuAvailable = false; }
      }
      const enableGL = config.graphics !== false && webgl2Available;
      const enableVulkan = config.vulkan !== false && webgpuAvailable;
      const enableWayland = config.wayland !== false;
      graphicsStatus = { webgl2: webgl2Available, webgpu: webgpuAvailable, gl: enableGL, gpu: enableGL, vk: enableVulkan, wayland: enableWayland };
      say("[Graphics] WebGL2=" + webgl2Available + ", WebGPU=" + webgpuAvailable + ", guest GL=" + enableGL + ", virtio-GPU=" + enableGL + ", Vulkan=" + enableVulkan + ", Wayland=" + enableWayland);
      const servers = String(config.wispServers || DEFAULT_WISP).split(/[\r\n,]+/).map(value => value.trim()).filter(Boolean);
      if (config.network && !servers.length) throw new Error("Enter at least one Wisp server in Unkernel Settings.");
      if (typeof sdk.wispBackend !== "function") throw new Error("This Unkernel SDK build does not expose wispBackend().");
      const useWorker = config.worker !== false;
      const workerNet = config.network ? { kind: "net", backend: { kind: "wisp", servers } } : undefined;
      const pageWisp = config.network && !useWorker ? sdk.wispBackend(servers, { lookup: resolveIPv4 }) : undefined;
      const pageNet = pageWisp && typeof sdk.fetchRoutes === "function" ? sdk.fetchRoutes(pageWisp, DEBIAN_HTTP_ROUTES) : pageWisp;
      const net = !config.network ? undefined : useWorker ? workerNet : pageNet;
      say("Wisp: " + (config.network ? servers.join(", ") : "disabled"));
      say("Debian HTTP mirrors: " + (!config.network ? "network disabled" : useWorker ? "worker WISP backend" : typeof sdk.fetchRoutes === "function" ? "HTTPS-routed mirrors" : "WISP"));
      say("[Starting Debian 13 guest…]");
      const kernelOptions = {
        cpus: Math.max(1, Math.min(16, Number(config.cpus) || 1)),
        distro: distroUrl,
        memoryMiB: Math.max(128, Math.min(4096, Number(config.memoryMiB) || 768)),
        jit: config.jit !== false,
        gl: enableGL,
        gpu: enableGL,
        vk: enableVulkan,
        shm: enableWayland,
        cmdline: ["console=hvc0", "rdinit=/init", ...(enableGL ? ["kw.gl=1"] : []), ...(enableWayland ? ["kw.wayland=1"] : [])].join(" "),
        ...(options.persistentDisk === false ? {} : { disks: [{ kind: "data", template: "bundled", backend: "opfs" }] }),
        net,
        mounts: { "/mnt/webos": mount.fs }
      };
      let created: KernelInstance;
      const kernelStartedAt = performance.now();
      try {
        created = await sdk.createKernel({ ...kernelOptions, worker: useWorker }) as KernelInstance;
        runtimeMode = useWorker ? "worker" : "page";
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const workerJspiFailure = useWorker && /WebAssembly\.(?:Suspending|promising).*not defined|(?:Suspending|promising).*not defined/i.test(message);
        if (!workerJspiFailure) throw error;
        workerFallbackReason = message;
        say("[Worker context lacks JSPI; retrying Debian in the page context…]");
        created = await sdk.createKernel({ ...kernelOptions, worker: false }) as KernelInstance;
        runtimeMode = "page-fallback";
      }
      phaseDurations.kernelCreateMs = Math.round(performance.now() - kernelStartedAt);
      if (disposed || runId !== generation) {
        try { created.write("poweroff\n"); } catch { /* Guest is being discarded. */ }
        return;
      }
      vm = created;
      created.onOutput(bytes => { if (!disposed && runId === generation) queueOutput(bytes); });
      // Install the minimal SparkOS Linux app and graphics baseline once per persistent guest.
      // Only write the marker after every package operation succeeds; failed installs retry next boot.
      const provisionDebian = async (guest: KernelInstance) => {
        if (!guest.exec) { say("[First boot] Guest exec unavailable; package setup will retry next boot."); return; }
        const marker = "/var/lib/sparkos/first-boot-packages-v1";
        try {
          const check = await guest.exec("/bin/sh", ["-lc", "test -f " + marker + " && printf done || printf needed"]);
          const checkText = check.stdout instanceof Uint8Array ? new TextDecoder().decode(check.stdout) : String(check.stdout || "");
          if (checkText.includes("done")) { say("[First boot] Debian tools already provisioned."); return; }
          if (!config.network) { say("[First boot] Guest networking is disabled; package setup deferred until a network-enabled boot."); return; }
          const identity = await guest.exec("/bin/sh", ["-lc", "if [ \"$(id -u)\" = 0 ]; then printf root; elif command -v sudo >/dev/null 2>&1; then printf sudo; else printf missing; fi"]);
          const identityText = identity.stdout instanceof Uint8Array ? new TextDecoder().decode(identity.stdout) : String(identity.stdout || "");
          const apt = identityText.includes("root") ? "apt-get" : identityText.includes("sudo") ? "sudo -n apt-get" : "";
          if (!apt) throw new Error("Debian has neither root access nor sudo for automatic package setup.");
          const runApt = async (label: string, args: string) => {
            say("[First boot] " + label);
            terminal?.writeln("\r\n[SparkOS first boot] " + label);
            const command = "export DEBIAN_FRONTEND=noninteractive; " + apt + " " + args + " 2>&1; rc=$?; printf '\\n__SPARKOS_FIRST_BOOT_EXIT__=%s\\n' \"$rc\"; exit 0";
            const result = await guest.exec!("/bin/sh", ["-lc", command]);
            const output = result.stdout instanceof Uint8Array ? new TextDecoder().decode(result.stdout) : String(result.stdout || "");
            const display = output.replace(/\n?__SPARKOS_FIRST_BOOT_EXIT__=\d+\s*$/, "");
            if (display) terminal?.write(display.endsWith("\n") ? display : display + "\n");
            const exit = output.match(/__SPARKOS_FIRST_BOOT_EXIT__=(\d+)/);
            if (!exit || Number(exit[1]) !== 0) throw new Error(label + " failed: " + output.slice(-1200));
          };
          await runApt("Refreshing Debian package indexes…", "update -o Acquire::Retries=2");
          await runApt("Installing SparkOS Linux app and graphics tools…", "install -y --no-install-recommends foot fonts-dejavu-core mesa-utils libegl-mesa0 libgles2 libgl1-mesa-dri libvulkan1 mesa-vulkan-drivers vulkan-tools");
          const mark = await guest.exec!("/bin/sh", ["-lc", "install -d /var/lib/sparkos && printf 'v1\\n' > " + marker + " && test -f " + marker]);
          const markText = mark.stdout instanceof Uint8Array ? new TextDecoder().decode(mark.stdout) : String(mark.stdout || "");
          if (markText.includes("error")) throw new Error("Could not save the first-boot completion marker.");
          say("[First boot] Debian tools installed and provisioning marker saved.");
          terminal?.writeln("[SparkOS first boot] Package setup complete.");
        } catch (error) {
          console.warn("[SparkOS:Unkernel] First-boot package setup failed; it will retry next boot:", error);
          terminal?.writeln("\r\n[SparkOS first boot] Package setup did not finish; it will retry next boot.");
        }
      };
      await provisionDebian(created);
      term.onData((data: string) => {
        if (vm === created && !shuttingDown) {
          try { created.write(data); } catch (error) { say("[Input error: " + (error instanceof Error ? error.message : String(error)) + "]"); }
        }
      });
      task = window.WebOS?.processes?.register?.({
        id: instanceId === "default" ? "linux-guest" : "linux-guest-" + instanceId, name: guestName, kind: "virtual-machine",
        detail: "Linux guest with Wisp networking and the permissioned /mnt/webos ↔ Explorer /Linux mount"
      }) || null;
      // Each VM publishes its own runtime handle below.
      setState("Running · Debian 13", true);
      say("[Debian guest started]");
      window.setTimeout(() => { if(vm===created&&!disposed) void (runtimeApi.scanLinuxApps as () => Promise<unknown>)().catch(error=>say("[Linux app scan] "+(error instanceof Error?error.message:String(error)))); }, 500);
      created.exited.then(result => {
        if (vm !== created) return;
        vm = null;
        linuxDisplayBridge?.dispose();
        linuxDisplayBridge = null;
        endTask();
        if (!disposed) { setState("Stopped"); say("[Guest exited: " + (result.kind || "unknown") + ", code " + (result.code ?? "unknown") + "]"); }
      }).catch(error => {
        if (vm === created) vm = null;
        endTask();
        if (!disposed) { setState("Guest error"); say("[Guest error: " + (error instanceof Error ? error.message : String(error)) + "]"); }
      });
      fit();
      term.focus();
    } catch (error) {
      if (!disposed && runId === generation) {
        const message = error instanceof Error ? error.message : String(error);
        lastStartupError = message;
        runtimeMode = "not-started";
        phaseDurations.totalUntilFailureMs = Math.round(performance.now() - bootStartedAt);
        console.error("[SparkOS:Unkernel] Startup failed:", error);
        if (!terminal) terminalHost.textContent = "Unkernel startup failed: " + message;
        setState("Startup failed");
      }
    } finally {
      if (runId === generation) starting = false;
      if (!disposed && vm) setState("Running · Debian 13", true);
      else if (!disposed && !vm) start.disabled = false;
    }
  }
  let linuxAppScanTimer: number | undefined;
  const runtimeApi: Record<string, unknown> = {
    id: instanceId,
    name: guestName,
    start: () => { if (!vm && !starting && !disposed) void boot(); },
    shutdown: () => stopGuest(),
    restart: async () => { await stopGuest(); if (!disposed) await boot(); },
    isRunning: () => !!vm,
    getConfig: () => readConfig(configKey),
    getStats: () => { try { return vm?.stats?.() || null; } catch { return null; } },
    getDiagnostics: () => ({
      id: instanceId,
      runtimeMode,
      unkernelRelease: activeUnkernelRelease?.tag || null,
      distroCachedInOPFS: true,
      workerRequested: readConfig(configKey).worker !== false,
      jitRequested: readConfig(configKey).jit !== false,
      graphics: { ...graphicsStatus },
      cpus: readConfig(configKey).cpus,
      memoryMiB: readConfig(configKey).memoryMiB,
      phaseDurations: { ...phaseDurations },
      startupElapsedMs: bootStartedAt ? Math.round(performance.now() - bootStartedAt) : null,
      workerFallbackReason,
      lastStartupError,
      sdkStats: (() => { try { return vm?.stats?.() ?? null; } catch { return null; } })()
    }),
    runCpuBenchmark: async () => {
      if (!vm?.exec) throw new Error("Guest command execution is not available.");
      const startedAt = performance.now();
      const result = await vm.exec("/bin/sh", ["-c", "i=0; while [ \"$i\" -lt 20000 ]; do i=$((i+1)); done; printf '%s\\n' \"$i\""]);
      const durationMs = Math.round(performance.now() - startedAt);
      const raw = result?.stdout;
      const output = raw instanceof Uint8Array ? new TextDecoder().decode(raw) : String(raw || "");
      if (!output.includes("20000")) throw new Error("CPU benchmark did not complete as expected. Output: " + output.slice(0, 120));
      return { iterations: 20000, durationMs, iterationsPerSecond: Math.round(20000 / Math.max(durationMs / 1000, 0.001)) };
    },
    getTelemetry: async () => {
      if (!vm?.exec) return null;
      const read = async (file: string) => {
        const result = await vm!.exec!("cat", [file]);
        const value = result?.stdout;
        return value instanceof Uint8Array ? new TextDecoder().decode(value) : String(value || "");
      };
      try {
        const [cpuStat, memInfo, loadAvg] = await Promise.all([read("/proc/stat"), read("/proc/meminfo"), read("/proc/loadavg")]);
        return { cpuStat, memInfo, loadAvg, sampledAt: Date.now() };
      } catch { return null; }
    },
    scanLinuxApps: async () => {
      if(!vm?.exec) throw new Error("Start Debian before scanning Linux applications.");
      const result=await vm.exec("/bin/sh",["-c","find /usr/share/applications /usr/local/share/applications \"$HOME/.local/share/applications\" -type f -name '*.desktop' 2>/dev/null | while IFS= read -r f; do printf '\\n__SPARKOS_DESKTOP_ENTRY__\\n__SPARKOS_FILE__=%s\\n' \"$f\"; cat \"$f\"; done"]);
      const raw=result?.stdout instanceof Uint8Array?new TextDecoder().decode(result.stdout):String(result?.stdout||"");
      const apps=parseDesktopEntries(raw,instanceId);
      const registry=window.WebOSAppRegistry;
      const existing=new Set(apps.map(app=>app.id));
      if(registry){
        for(const old of registry.all().filter((item:any)=>item.linuxApp===true&&item.instanceId===instanceId)) if(!existing.has(old.id)) registry.unregister(old.id);
        for(const app of apps) registry.register({...app,handler:(_api:unknown)=>window.SparkOSKernelAPI?.launchLinuxApp(app)});
      }
      window.dispatchEvent(new CustomEvent("sparkos:linux-apps-discovered",{detail:{instanceId,apps}}));
      say("[KernelAPI] Discovered "+apps.length+" Linux application(s).");
      return apps;
    },
    launchLinuxApp: async (app:DiscoveredLinuxApp) => {
      if(!vm?.exec) throw new Error("The Debian guest is not running.");
      if(app.instanceId!==instanceId) throw new Error("This Linux app belongs to a different Unkernel instance.");
      if(!linuxDisplayBridge) linuxDisplayBridge=new LinuxDisplayBridge(vm as unknown as ConstructorParameters<typeof LinuxDisplayBridge>[0],message=>say(message));
      return linuxDisplayBridge.launch(app.exec,app.id);
    },
    installComponent: async (componentId: KernelComponentId, onStatus?: (message: string) => void) => {
      const packageSets: Record<KernelComponentId, string[]> = {
        wayland: ["weston", "wayland-protocols", "libwayland-client0", "libwayland-cursor0", "libwayland-egl1", "libwayland-server0"],
        x11: ["xserver-xorg-core", "xinit", "x11-xserver-utils", "xauth", "xterm"],
        xwayland: ["xwayland"],
        mesa: ["mesa-utils", "libgl1-mesa-dri", "libegl1-mesa", "mesa-va-drivers"],
        vulkan: ["libvulkan1", "mesa-vulkan-drivers", "vulkan-tools"]
      };
      const packages = packageSets[componentId];
      if (!packages) throw new Error("KernelAPI rejected an unknown component.");
      if (!vm?.exec) throw new Error("Start the Debian guest before installing Linux components.");
      if (!readConfig(configKey).network) throw new Error("Enable guest networking and save Unkernel settings before installing packages.");
      if (packageInstallInProgress) throw new Error("Another KernelAPI package operation is already running.");
      packageInstallInProgress = true;
      const guest = vm;
      const report = (message: string) => { onStatus?.(message); console.info("[SparkOS:APT]", message); };
      const outputText = (value: string | Uint8Array | undefined) => value instanceof Uint8Array ? new TextDecoder().decode(value) : String(value || "");
      const runApt = async (command: string) => {
        const result = await guest.exec!("/bin/sh", ["-c", command + "; result=$?; printf '\\n__SPARKOS_KERNELAPI_EXIT__=%s\\n' \"$result\"; exit 0"]);
        const output = outputText(result?.stdout);
        const displayOutput = output.replace(/\n?__SPARKOS_KERNELAPI_EXIT__=\d+\s*$/, "");
        if (displayOutput) terminal?.write(displayOutput.endsWith("\n") ? displayOutput : displayOutput + "\n");
        const exit = output.match(/__SPARKOS_KERNELAPI_EXIT__=(\d+)/);
        if (!exit) throw new Error("The Debian package command ended without an exit status. " + output.slice(-1000));
        if (Number(exit[1]) !== 0) throw new Error("Debian package command exited with status " + exit[1] + ". " + output.slice(-1600));
        return output;
      };
      try {
        report("Repairing Debian APT cache permissions…");
        await runApt("sudo -n install -d -m 0755 /var/lib/apt/lists/partial /var/cache/apt/archives/partial 2>&1");
        if (vm !== guest || disposed) throw new Error("The Debian guest stopped during package installation.");
        report("Refreshing Debian package indexes…");
        await runApt("export DEBIAN_FRONTEND=noninteractive; sudo -n apt-get update -o Acquire::Retries=2 2>&1");
        if (vm !== guest || disposed) throw new Error("The Debian guest stopped during package installation.");
        report("Installing " + packages.join(", ") + "…");
        const output = await runApt("export DEBIAN_FRONTEND=noninteractive; sudo -n apt-get install -y --no-install-recommends " + packages.join(" ") + " 2>&1");
        if (vm !== guest || disposed) throw new Error("The Debian guest stopped before installation completed.");
        report("Installed " + componentId + " successfully.");
        if(componentId==="wayland"||componentId==="xwayland") { try { await (runtimeApi.scanLinuxApps as () => Promise<unknown>)(); } catch(error) { report("Application rescan skipped: "+(error instanceof Error?error.message:String(error))); } }
        return { component: componentId, packages, output: output.slice(-8000) };
      } catch (error) {
        report("Installation failed: " + (error instanceof Error ? error.message : String(error)).slice(0, 500));
        throw error;
      } finally { packageInstallInProgress = false; }
    },
    getState: () => ({ id: instanceId, running: !!vm, state: state.textContent, ...readConfig(configKey) })
  };
  diagnostics.addEventListener("click", async () => {
    diagnostics.disabled = true;
    try {
      say("[Runtime diagnostics]");
      say(JSON.stringify((runtimeApi.getDiagnostics as () => unknown)()));
      if (vm?.exec) {
        say("[Running short guest CPU benchmark…]");
        say("[CPU benchmark] " + JSON.stringify(await (runtimeApi.runCpuBenchmark as () => Promise<unknown>)()));
      } else {
        say("[CPU benchmark unavailable: Debian is not running.]");
      }
    } catch (error) {
      say("[Diagnostics failed: " + (error instanceof Error ? error.message : String(error)) + "]");
    } finally { diagnostics.disabled = false; }
  });
  window.WebOSUnkernelRuntimes ||= new Map();
  window.WebOSUnkernelRuntimes.set(instanceId, runtimeApi);
  if(linuxAppScanTimer!==undefined) window.clearInterval(linuxAppScanTimer);
  linuxAppScanTimer=window.setInterval(()=>{if(vm&&!disposed) void (runtimeApi.scanLinuxApps as () => Promise<unknown>)().catch(error=>console.warn("[KernelAPI] Linux app discovery failed:",error));},20000);
  if (instanceId === "default") window.WebOSUnkernelRuntime = runtimeApi;
  settings.addEventListener("click", () => {
    const current = readConfig();
    const server = window.prompt("Wisp server URL(s), separated by commas:", current.wispServers);
    if (server === null) return;
    const cpus = window.prompt("Guest CPU cores (1–16):", String(current.cpus));
    if (cpus === null) return;
    const memory = window.prompt("Guest memory in MiB (128–4096):", String(current.memoryMiB));
    if (memory === null) return;
    const graphics = window.prompt("Guest OpenGL / virtio-GPU (on/off):", current.graphics === false ? "off" : "on");
    if (graphics === null) return;
    const vulkan = window.prompt("Guest Vulkan via WebGPU (on/off):", current.vulkan === false ? "off" : "on");
    if (vulkan === null) return;
    const wayland = window.prompt("Linux GUI app windows (Wayland, on/off):", current.wayland === false ? "off" : "on");
    if (wayland === null) return;
    const next = { ...current, wispServers: server.trim() || DEFAULT_WISP, cpus: Math.max(1, Math.min(16, Number(cpus) || 1)), memoryMiB: Math.max(128, Math.min(4096, Number(memory) || 768)), graphics: graphics.trim().toLowerCase() !== "off", vulkan: vulkan.trim().toLowerCase() !== "off", wayland: wayland.trim().toLowerCase() !== "off" };
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(next)); say("[Unkernel settings saved. Restart Debian to apply changes.]"); }
    catch { say("[Could not save Unkernel settings in browser storage.]"); }
  });
  terminalToggle.addEventListener("click", () => {
    terminalHost.hidden = !terminalHost.hidden;
    terminalToggle.textContent = terminalHost.hidden ? "Open terminal" : "Hide terminal";
    if (!terminalHost.hidden) { fit(); terminal?.focus(); }
  });
  start.addEventListener("click", () => { if (vm) { void stopGuest(); return; } void boot(); });
  stop.addEventListener("click", () => { void stopGuest(); });
  win.addEventListener("webos:window-close", () => {
    disposed = true;
    if(linuxAppScanTimer!==undefined) window.clearInterval(linuxAppScanTimer);
    linuxAppScanTimer=undefined;
    generation++;
    resizeObserver?.disconnect();
    window.removeEventListener("resize", constrainWindowToViewport);
    if (vm) { try { vm.write("poweroff\n"); } catch { /* Window teardown also releases the worker. */ } vm = null; }
    endTask();
    mount?.dispose();
    mount = null;
    for (const objectUrl of distroObjectUrls) URL.revokeObjectURL(objectUrl);
    distroObjectUrls = [];
    if (window.WebOSUnkernelRuntimes?.get(instanceId) === runtimeApi) window.WebOSUnkernelRuntimes.delete(instanceId);
    if (instanceId === "default" && window.WebOSUnkernelRuntime === runtimeApi) window.WebOSUnkernelRuntime = null;
    try { terminal?.dispose(); } catch { /* Ignore terminal teardown failures. */ }
  }, { once: true });
  void boot();
  return win;
}
