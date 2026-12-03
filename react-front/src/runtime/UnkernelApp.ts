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
};
type UnkernelConfig = { cpus: number; memoryMiB: number; network: boolean; worker: boolean; jit: boolean; wispServers: string };
const SDK_URL = "https://unpkg.com/unkernel@0.3.0-261130-3ef745b/dist/web.mjs";
const TERMINAL_URL = "https://esm.sh/@xterm/xterm@5.5.0";
const FIT_URL = "https://esm.sh/@xterm/addon-fit@0.10.0";
const DEBIAN_IMAGE = "https://mirror.unkernel.dev/github/pithings/unkernel/releases/download/v0.3.0-261130-3ef745b/debian.erofs";
const DEFAULT_WISP = "wss://wisp.unkernel.dev/";
const CONFIG_KEY = "webos-unkernel-settings";
const DEFAULT_CONFIG: UnkernelConfig = { cpus: 1, memoryMiB: 768, network: true, worker: true, jit: true, wispServers: DEFAULT_WISP };
function readConfig(): UnkernelConfig {
  try { return { ...DEFAULT_CONFIG, ...JSON.parse(localStorage.getItem(CONFIG_KEY) || "{}") }; }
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
export function launchUnkernel(createWindow: (title: string, content: HTMLElement) => HTMLElement | null): HTMLElement | null {
  const root = document.createElement("section");
  root.className = "webos-unkernel";
  root.style.cssText = "height:100%;min-height:0;display:flex;flex-direction:column;background:#171a1c;color:#e6e6e6;overflow:hidden";
  const toolbar = document.createElement("header");
  toolbar.style.cssText = "display:flex;align-items:center;gap:8px;padding:8px 10px;background:#20262b;border-bottom:1px solid #ffffff18;font:12px system-ui";
  const state = document.createElement("span");
  state.textContent = "Stopped";
  state.style.cssText = "flex:1;color:#9ba9b5";
  const start = document.createElement("button");
  start.type = "button"; start.textContent = "Start Debian";
  const stop = document.createElement("button");
  stop.type = "button"; stop.textContent = "Shut down"; stop.disabled = true;
  const settings = document.createElement("button");
  settings.type = "button"; settings.textContent = "Settings";
  [start, stop, settings].forEach(button => { button.style.cssText = "border:1px solid #ffffff24;border-radius:6px;background:#303a42;color:#edf2f7;padding:6px 10px;cursor:pointer"; });
  toolbar.append(state, start, stop, settings);
  const terminalHost = document.createElement("div");
  terminalHost.className = "webos-unkernel-terminal";
  terminalHost.style.cssText = "flex:1;min-height:0;padding:8px;overflow:hidden";
  root.append(toolbar, terminalHost);
  const win = createWindow("Unkernel · Debian 13", root);
  if (!win) return null;
  win.classList.add("UnkernelWindow");
  win.style.width = Math.min(960, Math.max(560, window.innerWidth - 48)) + "px";
  win.style.height = Math.min(680, Math.max(420, window.innerHeight - 120)) + "px";
  win.style.left = Math.max(16, (window.innerWidth - parseInt(win.style.width, 10)) / 2) + "px";
  win.style.top = "64px";

  let vm: KernelInstance | null = null;
  let terminal: TerminalInstance | null = null;
  let fitAddon: { fit: () => void } | null = null;
  let disposed = false;
  let starting = false;
  let shuttingDown = false;
  let resizeObserver: ResizeObserver | null = null;
  let generation = 0;
  const say = (message: string) => terminal?.writeln("\r\n" + message);
  const fit = () => { try { fitAddon?.fit(); } catch { /* Terminal may not be ready yet. */ } };
  const setState = (value: string, running = false) => {
    state.textContent = value;
    state.style.color = running ? "#55e69b" : "#9ba9b5";
    start.disabled = running || starting;
    stop.disabled = !running;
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
    } catch (error) { say("[Shutdown: " + (error instanceof Error ? error.message : String(error)) + "]"); }
    if (vm === guest) vm = null;
    shuttingDown = false;
    setState("Stopped");
    say("[Guest stopped]");
  }
  async function boot() {
    if (starting || vm || disposed) return;
    starting = true;
    const runId = ++generation;
    setState("Loading Unkernel…");
    terminalHost.replaceChildren();
    try {
      if (!window.isSecureContext) throw new Error("Unkernel requires HTTPS or localhost.");
      if (!navigator.storage?.getDirectory) throw new Error("This browser does not support the Origin Private File System (OPFS).");
      appendStyle();
      const [sdk, xtermModule, fitModule] = await Promise.all([
        import(SDK_URL), import(TERMINAL_URL), import(FIT_URL)
      ]);
      if (disposed || runId !== generation) return;
      const Terminal = xtermModule.Terminal;
      const FitAddon = fitModule.FitAddon;
      terminal = new Terminal({
        cursorBlink: true, convertEol: true, scrollback: 5000,
        fontFamily: 'ui-monospace, "Cascadia Code", Consolas, monospace',
        fontSize: 14, lineHeight: 1.2,
        theme: { background: "#171a1c", foreground: "#e6e6e6", cursor: "#f2f2f2", selectionBackground: "#46515d", green: "#35d07f", brightGreen: "#55e69b" }
      });
      fitAddon = new FitAddon();
      terminal.loadAddon(fitAddon);
      terminal.open(terminalHost);
      terminal.writeln("Unkernel · Debian GNU/Linux 13");
      terminal.writeln("Preparing WebAssembly runtime…");
      fit();
      resizeObserver = new ResizeObserver(fit);
      resizeObserver.observe(terminalHost);
      terminal.focus();
      if (typeof sdk.checkSupport === "function") {
        const support = await sdk.checkSupport();
        if (!support.ok) throw new Error((support.problems || ["Required WebAssembly features are unavailable."]).join("\n"));
      }
      const config = readConfig();
      const servers = String(config.wispServers || DEFAULT_WISP).split(/[\r\n,]+/).map(value => value.trim()).filter(Boolean);
      if (config.network && !servers.length) throw new Error("Enter at least one Wisp server in Unkernel Settings.");
      const network = !config.network ? undefined : { kind: "net", backend: { kind: "wisp", servers } };
      terminal.writeln("Wisp: " + (config.network ? servers.join(", ") : "disabled"));
      terminal.writeln("Starting Debian guest…");
      const created = await sdk.createKernel({
        worker: config.worker !== false,
        cpus: Math.max(1, Math.min(16, Number(config.cpus) || 1)),
        distro: DEBIAN_IMAGE,
        memoryMiB: Math.max(256, Math.min(4096, Number(config.memoryMiB) || 768)),
        jit: config.jit !== false,
        disks: [{ kind: "data", template: "bundled", backend: "opfs" }],
        net: network
      }) as KernelInstance;
      if (disposed || runId !== generation) {
        try { created.write("poweroff\n"); } catch { /* Guest is being discarded. */ }
        return;
      }
      vm = created;
      created.onOutput(bytes => { if (!disposed && runId === generation) terminal?.write(bytes); });
      terminal.onData(data => { if (vm === created && !shuttingDown) { try { created.write(data); } catch (error) { say("[Input error: " + String(error) + "]"); } } });
      setState("Running · Debian 13", true);
      say("[Debian guest started]");
      created.exited.then(result => {
        if (vm !== created) return;
        vm = null;
        if (!disposed) { setState("Stopped"); say("[Guest exited: " + (result.kind || "unknown") + ", code " + (result.code ?? "unknown") + "]"); }
      }).catch(error => {
        if (vm === created) vm = null;
        if (!disposed) { setState("Guest error"); say("[Guest error: " + (error instanceof Error ? error.message : String(error)) + "]"); }
      });
      fit();
      terminal.focus();
    } catch (error) {
      if (!disposed && runId === generation) {
        const message = error instanceof Error ? error.message : String(error);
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
  settings.addEventListener("click", () => {
    const current = readConfig();
    const server = window.prompt("Wisp server URL(s), separated by commas:", current.wispServers);
    if (server === null) return;
    const cpus = window.prompt("Guest CPU cores (1–16):", String(current.cpus));
    if (cpus === null) return;
    const memory = window.prompt("Guest memory in MiB (256–4096):", String(current.memoryMiB));
    if (memory === null) return;
    const next = { ...current, wispServers: server.trim() || DEFAULT_WISP, cpus: Math.max(1, Math.min(16, Number(cpus) || 1)), memoryMiB: Math.max(256, Math.min(4096, Number(memory) || 768)) };
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(next)); say("[Unkernel settings saved. Restart the guest to apply changes.]"); }
    catch { say("[Could not save Unkernel settings in browser storage.]"); }
  });
  start.addEventListener("click", () => { void boot(); });
  stop.addEventListener("click", () => { void stopGuest(); });
  win.addEventListener("webos:window-close", () => {
    disposed = true;
    generation++;
    resizeObserver?.disconnect();
    if (vm) { try { vm.write("poweroff\n"); } catch { /* Closing the window also releases the worker. */ } vm = null; }
    try { terminal?.dispose(); } catch { /* Ignore terminal teardown failures. */ }
  }, { once: true });
  void boot();
  return win;
}
