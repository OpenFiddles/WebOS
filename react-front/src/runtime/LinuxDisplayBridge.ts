import { createWland, createStreamLink, type Wland, type ViewWindow } from "wland/client";

type VsockConnection = { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array>; close?: () => void };
type SharedBuffer = { read: () => Promise<Uint8Array>; views: () => Uint8Array[]; close?: () => Promise<void> | void };
type WlandBufferHandle = { kind: "kwshm"; id: number; size: number };
type GuestVm = {
  vsock?: { listen: (port: number) => { accept: () => Promise<VsockConnection>; close?: () => void } };
  shm?: { inPlace?: boolean; openId: (id: bigint) => Promise<SharedBuffer> };
  exec?: (command: string, args?: string[]) => Promise<{ stdout?: string | Uint8Array; stderr?: string | Uint8Array; exitCode?: number }>;
};
type NativeWindow = HTMLElement & { __sparkosLinuxEntry?: ReturnType<Wland["windows"]>[number] };
type Mounted = { shell: NativeWindow; element: HTMLElement; closing: boolean };
const WLAND_VSOCK_PORT = 1023;

declare global {
  interface Window {
    createWindow?: (title: string, content: string | HTMLElement) => HTMLElement | null;
    focusWindow?: (win: HTMLElement) => void;
    setWindowMaximized?: (win: HTMLElement, maximize: boolean) => void;
  }
}

export class LinuxDisplayBridge {
  private vm: GuestVm;
  private container: HTMLElement;
  private listener: ReturnType<NonNullable<GuestVm["vsock"]>["listen"]> | null = null;
  private compositor: Wland | null = null;
  private mounted = new Map<string, Mounted>();
  private disposed = false;
  private starting: Promise<void> | null = null;
  private launchingAppId = "linux-app";
  private onStatus: (message: string) => void;

  constructor(vm: GuestVm, onStatus: (message: string) => void = () => {}) {
    this.vm = vm;
    this.onStatus = onStatus;
    this.container = document.createElement("div");
    this.container.className = "sparkos-wland-host";
    this.container.setAttribute("aria-hidden", "true");
    this.container.style.cssText = "position:fixed;left:0;top:0;width:100vw;height:100dvh;overflow:hidden;pointer-events:none;z-index:-1;opacity:0";
    document.body.append(this.container);
  }

  private async start(): Promise<void> {
    if (this.compositor) return;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      if (!this.vm.vsock?.listen) throw new Error("Unkernel's vsock transport is unavailable. Restart Debian with vsock enabled.");
      this.listener = this.vm.vsock.listen(WLAND_VSOCK_PORT);
      const streams = (async function* (bridge: LinuxDisplayBridge) {
        while (!bridge.disposed && bridge.listener) {
          let connection: VsockConnection;
          try { connection = await bridge.listener.accept(); }
          catch (error) { if (bridge.disposed) return; throw error; }
          yield { readable: connection.readable, writable: connection.writable };
        }
      })(this);

      const compositor = await createWland({
        container: this.container,
        link: createStreamLink(streams),
        buffers: this.vm.shm ? {
          open: (handle: WlandBufferHandle) => this.vm.shm!.openId(BigInt(handle.id)),
          read: async (token: SharedBuffer, offset: number, destination: Uint8Array) => {
            const bytes = await token.read();
            destination.set(bytes.subarray(offset, offset + destination.length));
          },
          view: (token: SharedBuffer, offset: number, length: number) => {
            if (!this.vm.shm?.inPlace) return null;
            const parts: Uint8Array[] = [];
            let skip = offset, remaining = length;
            for (const segment of token.views()) {
              if (skip >= segment.byteLength) { skip -= segment.byteLength; continue; }
              const take = Math.min(remaining, segment.byteLength - skip);
              if (take > 0) parts.push(segment.subarray(skip, skip + take));
              remaining -= take;
              skip = 0;
              if (!remaining) break;
            }
            if (remaining) return null;
            return parts.length === 1 ? parts[0] : parts;
          },
          close: (token: SharedBuffer) => token.close?.()
        } : undefined,
        webgl: "auto",
        clipboard: true,
        dnd: true,
        shortcuts: false,
        browserFullscreen: false,
        decorations: "server",
        mount: (viewWindow: ViewWindow) => this.mountWindow(viewWindow),
        unmount: (viewWindow: ViewWindow) => this.unmountWindow(viewWindow),
        onWindowsChange: () => this.syncWindows(),
        onFocusChange: () => this.syncFocus(),
        onEvent: event => {
          if (event.type === "log") this.onStatus("[wland] " + event.line);
          else if (event.type === "close") this.onStatus("[wland] Display relay disconnected.");
        }
      });
      if (this.disposed) { compositor.dispose(); return; }
      this.compositor = compositor;
      this.syncWindows();
      this.onStatus("Wayland compositor connected to SparkOS Native Window.");
    })().finally(() => { this.starting = null; });
    return this.starting;
  }

  private mountWindow(viewWindow: ViewWindow): void {
    if (this.disposed || this.mounted.has(viewWindow.key)) return;
    const shell = window.createWindow?.("Linux · " + (viewWindow.title || viewWindow.appId || "Application"), viewWindow.element) as NativeWindow | null;
    if (!shell) throw new Error("SparkOS could not create a Native Window for a Wayland surface.");
    const body = shell.querySelector<HTMLElement>(".window-body");
    if (body) body.style.cssText += ";padding:0;overflow:hidden;display:flex;min-height:0";
    viewWindow.element.style.cssText += ";position:relative;inset:auto;width:100%;height:100%;min-width:0;min-height:0;flex:1;pointer-events:auto";
    shell.style.width = "720px";
    shell.style.height = "520px";
    shell.dataset.sparkosLinuxWindow = viewWindow.key;
    shell.dataset.sparkosLinuxAppId = viewWindow.appId || this.launchingAppId;
    shell.dataset.webosAppId = this.launchingAppId;
    const mounted: Mounted = { shell, element: viewWindow.element, closing: false };
    this.mounted.set(viewWindow.key, mounted);
    shell.addEventListener("webos:window-close", () => {
      if (mounted.closing) return;
      mounted.closing = true;
      this.compositor?.windows().find(item => item.key === viewWindow.key)?.close();
    });
    shell.addEventListener("webos:window-minimize", () => {
      this.compositor?.windows().find(item => item.key === viewWindow.key)?.minimize();
    });
    shell.addEventListener("webos:window-maximize", event => {
      const detail = (event as CustomEvent<{ maximized: boolean }>).detail;
      this.compositor?.windows().find(item => item.key === viewWindow.key)?.setMaximized(!!detail?.maximized);
    });
    shell.addEventListener("webos:window-focus", () => {
      this.compositor?.windows().find(item => item.key === viewWindow.key)?.raise();
    });
    this.syncWindows();
  }

  private unmountWindow(viewWindow: ViewWindow): void {
    const mounted = this.mounted.get(viewWindow.key);
    if (!mounted) return;
    this.mounted.delete(viewWindow.key);
    mounted.closing = true;
    if (mounted.shell.isConnected) {
      mounted.shell.dispatchEvent(new CustomEvent("webos:linux-window-unmount"));
      mounted.shell.remove();
      window.dispatchEvent(new CustomEvent("webos:windows-changed"));
    }
  }

  private syncWindows(): void {
    if (!this.compositor) return;
    for (const entry of this.compositor.windows()) {
      const mounted = this.mounted.get(entry.key);
      if (!mounted) continue;
      mounted.shell.__sparkosLinuxEntry = entry;
      const title = mounted.shell.querySelector<HTMLElement>(".window-title-text");
      if (title && entry.title) title.textContent = entry.title;
      mounted.shell.dataset.sparkosLinuxAppId = entry.appId || mounted.shell.dataset.sparkosLinuxAppId || "linux-app";
      mounted.shell.classList.toggle("is-linux-focused", entry.focused);
      mounted.shell.classList.toggle("is-linux-minimized", entry.minimized);
    }
  }

  private syncFocus(): void {
    if (!this.compositor) return;
    const focused = this.compositor.windows().find(entry => entry.focused);
    if (!focused) return;
    const shell = this.mounted.get(focused.key)?.shell;
    if (shell?.isConnected) window.focusWindow?.(shell);
  }

  async launch(exec: string, appId: string): Promise<{ started: boolean; message: string }> {
    if (this.disposed) throw new Error("The Linux display bridge has been closed.");
    if (!this.vm.exec) throw new Error("Unkernel guest command execution is unavailable.");
    await this.start();
    this.launchingAppId = appId;
    const check = await this.vm.exec("/bin/sh", ["-lc", "command -v wland >/dev/null 2>&1 && command -v wlandr >/dev/null 2>&1 && printf ready || printf missing"]);
    const output = check.stdout instanceof Uint8Array ? new TextDecoder().decode(check.stdout) : String(check.stdout || "");
    if (!output.includes("ready")) {
      throw new Error("The Debian image needs both the wland CLI and wlandr relay executable. Check the wland package installation.");
    }

    // wlandr is the guest-side Wayland relay. It dials the browser compositor
    // over Unkernel vsock; --link-on-demand keeps it idle until an app connects.
    const relayCommand = [
      "if [ -f /tmp/sparkos-wlandr.pid ] && kill -0 $(cat /tmp/sparkos-wlandr.pid) 2>/dev/null; then",
      "  echo relay-running",
      "else",
      "  nohup wlandr --link vsock:2:" + WLAND_VSOCK_PORT + " --buffers kwshm --link-on-demand >/tmp/sparkos-wlandr.log 2>&1 </dev/null &",
      "  echo $! >/tmp/sparkos-wlandr.pid",
      "  sleep 1",
      "  kill -0 $(cat /tmp/sparkos-wlandr.pid) 2>/dev/null || { cat /tmp/sparkos-wlandr.log; exit 1; }",
      "  echo relay-started",
      "fi"
    ].join("\n");
    const relay = await this.vm.exec("/bin/sh", ["-lc", relayCommand]);
    const relayText = relay.stdout instanceof Uint8Array ? new TextDecoder().decode(relay.stdout) : String(relay.stdout || "");
    const relayError = relay.stderr instanceof Uint8Array ? new TextDecoder().decode(relay.stderr) : String(relay.stderr || "");
    if (typeof relay.exitCode === "number" && relay.exitCode !== 0) {
      throw new Error(relayError || relayText || "The guest wlandr relay failed to start. See /tmp/sparkos-wlandr.log.");
    }

    const safeId = appId.replace(/[^a-z0-9-]/gi, "-");
    // The CLI's "run" subcommand configures WAYLAND_DISPLAY/DBus and launches
    // the app. Calling "wland <app>" starts the server CLI, not an app.
    const command = "nohup wland run " + exec + " >/tmp/sparkos-wland-" + safeId + ".log 2>&1 </dev/null &";
    const result = await this.vm.exec("/bin/sh", ["-lc", command]);
    if (typeof result.exitCode === "number" && result.exitCode !== 0) {
      const stderr = result.stderr instanceof Uint8Array ? new TextDecoder().decode(result.stderr) : String(result.stderr || "");
      throw new Error(stderr || "The wland application launcher failed.");
    }
    this.onStatus("Started Linux application: " + appId + " (Wayland relay active).");
    return { started: true, message: "Linux application launch requested; waiting for its Wayland surface." };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.compositor?.dispose();
    this.compositor = null;
    this.listener?.close?.();
    this.listener = null;
    for (const mounted of this.mounted.values()) mounted.shell.remove();
    this.mounted.clear();
    this.container.remove();
  }
}
