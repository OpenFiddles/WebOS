import { requestUnkernelAccess, createUnkernelMount } from "./UnkernelWebOSMount";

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
const SDK_URL = "https://unpkg.com/unkernel@0.3.0-261130-3ef745b/dist/web.mjs";
const TERMINAL_URL = "https://esm.sh/@xterm/xterm@5.5.0";
const FIT_URL = "https://esm.sh/@xterm/addon-fit@0.10.0";
const DEBIAN_IMAGE = "https://mirror.unkernel.dev/github/pithings/unkernel/releases/download/v0.3.0-261130-3ef745b/debian.erofs";
const DEFAULT_WISP = "wss://flareos-wisp-relay.openfiddles.workers.dev/wisp/";
const CONFIG_KEY = "webos-unkernel-settings";
const DEFAULT_CONFIG: UnkernelConfig = { cpus: 1, memoryMiB: 768, network: true, worker: true, jit: true, graphics: true, vulkan: true, wayland: true, wispServers: DEFAULT_WISP };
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
  [start, stop, settings, diagnostics].forEach(button => { button.style.cssText = "flex:0 1 auto;min-width:0;white-space:nowrap;border:1px solid #ffffff24;border-radius:6px;background:#303a42;color:#edf2f7;padding:6px 10px;cursor:pointer"; });
  toolbar.append(state, start, stop, diagnostics, settings);
  const terminalHost = document.createElement("div");
  terminalHost.className = "webos-unkernel-terminal";
  terminalHost.style.cssText = "flex:1 1 auto;width:100%;min-width:0;min-height:0;box-sizing:border-box;padding:8px;overflow:hidden";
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
  let terminal: TerminalInstance | null = null;
  let fitAddon: { fit: () => void } | null = null;
  let mount: ReturnType<typeof createUnkernelMount> | null = null;
  let task: { end?: () => void } | null = null;
  let disposed = false, starting = false, shuttingDown = false;
  let resizeObserver: ResizeObserver | null = null;
  let generation = 0;
  let runtimeMode: "not-started" | "starting" | "worker" | "page" | "page-fallback" = "not-started";
  let workerFallbackReason: string | null = null;
  let lastStartupError: string | null = null;
  let bootStartedAt = 0;
  let phaseDurations: Record<string, number> = {};
  let graphicsStatus = { webgl2: false, webgpu: false, gl: false, gpu: false, vk: false, wayland: false };
  let outputFrame = 0;
  const outputQueue: Uint8Array[] = [];
  const flushOutput = () => {
    outputFrame = 0;
    if (disposed || !terminal || !outputQueue.length) { outputQueue.length = 0; return; }
    const chunks = outputQueue.splice(0, outputQueue.length);
    for (const chunk of chunks) terminal.write(chunk);
  };
  const queueOutput = (bytes: Uint8Array) => {
    if (disposed) return;
    outputQueue.push(bytes);
    if (!outputFrame) outputFrame = window.requestAnimationFrame(flushOutput);
  };
  const say = (message: string) => terminal?.writeln("\r\n" + message);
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
      const importStartedAt = performance.now();
      const [sdk, xtermModule, fitModule] = await Promise.all([import(SDK_URL), import(TERMINAL_URL), import(FIT_URL)]);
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
        distro: DEBIAN_IMAGE,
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
      created.exited.then(result => {
        if (vm !== created) return;
        vm = null;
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
        if (!terminal) terminalHost.textContent = "Unkernel startup failed: " + message;
        else { say("[Unkernel startup failed]"); terminal.writeln(message); }
        setState("Startup failed");
      }
    } finally {
      if (runId === generation) starting = false;
      if (!disposed && vm) setState("Running · Debian 13", true);
      else if (!disposed && !vm) start.disabled = false;
    }
  }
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
  start.addEventListener("click", () => { if (vm) { void stopGuest(); return; } void boot(); });
  stop.addEventListener("click", () => { void stopGuest(); });
  win.addEventListener("webos:window-close", () => {
    disposed = true;
    generation++;
    resizeObserver?.disconnect();
    window.removeEventListener("resize", constrainWindowToViewport);
    if (vm) { try { vm.write("poweroff\n"); } catch { /* Window teardown also releases the worker. */ } vm = null; }
    endTask();
    mount?.dispose();
    mount = null;
    if (window.WebOSUnkernelRuntimes?.get(instanceId) === runtimeApi) window.WebOSUnkernelRuntimes.delete(instanceId);
    if (instanceId === "default" && window.WebOSUnkernelRuntime === runtimeApi) window.WebOSUnkernelRuntime = null;
    try { terminal?.dispose(); } catch { /* Ignore terminal teardown failures. */ }
  }, { once: true });
  void boot();
  return win;
}
