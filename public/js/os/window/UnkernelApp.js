/* Unkernel: native-feeling terminal front end for the independent Debian guest. */
(() => {
  "use strict";

  // jsDelivr's +esm endpoint converts the package's browser entry to native ESM.
  // The previous esm.sh response leaked a CommonJS "exports" reference at runtime.
  const SDK_URL = "https://esm.unpkg.com/unkernel@0.3.0-261130-3ef745b/web?bundle&target=es2022";
  const TERMINAL_URL = "https://esm.sh/@xterm/xterm@5.5.0";
  const FIT_URL = "https://esm.sh/@xterm/addon-fit@0.10.0";
  const DEBIAN_IMAGE = "https://mirror.unkernel.dev/github/pithings/unkernel/releases/download/v0.3.0-261130-3ef745b/debian.erofs";
  const UPSTREAM_WISP = "wss://wisp.pi0.io:6680/";

  window.openUnkernel = function(api) {
    if (typeof closeLauncher === "function") closeLauncher();

    const root = document.createElement("section");
    root.className = "unkernel-app";
    const terminalHost = document.createElement("div");
    terminalHost.className = "unkernel-terminal-host";
    terminalHost.setAttribute("aria-label", "Debian 13 terminal");
    root.append(terminalHost);

    const win = createWindow("Unkernel", root);
    if (!win) return null;
    win.classList.add("UnkernelWindow");
    win.style.width = Math.min(960, Math.max(560, window.innerWidth - 48)) + "px";
    win.style.height = Math.min(680, Math.max(420, window.innerHeight - 120)) + "px";
    win.style.left = Math.max(16, (window.innerWidth - parseInt(win.style.width, 10)) / 2) + "px";
    win.style.top = "64px";

    let vm = null;
    let task = null;
    let terminal = null;
    let fitAddon = null;
    let disposed = false;
    let shuttingDown = false;
    let resizeObserver = null;
    let webosMount = null;

    const endTask = () => { try { task?.end?.(); } catch (_) {} task = null; };
    const writeLine = message => terminal?.writeln("\r\n" + message);
    const fit = () => { try { fitAddon?.fit(); } catch (_) {} };

    async function shutdown() {
      if (!vm || shuttingDown) return;
      shuttingDown = true;
      writeLine("[Shutting down Debian…]");
      try {
        vm.write("poweroff\n");
        await Promise.race([vm.exited, new Promise(resolve => setTimeout(resolve, 5000))]);
        await vm.sync?.();
      } catch (_) {}
      vm = null;
      shuttingDown = false;
      endTask();
      if (!disposed) {
        writeLine("[Guest stopped]");
        terminal.focus();
      }
    }

    async function boot() {
      try {
        if (!window.isSecureContext) throw new Error("A secure browser context (HTTPS or localhost) is required.");
        if (!navigator.storage?.getDirectory) throw new Error("This browser does not provide OPFS storage.");
        let sdk, xtermModule, fitModule, mountModule;
        try { sdk = await import(SDK_URL); }
        catch (error) { throw new Error("Unkernel SDK module failed to load: " + (error?.message || String(error))); }
        try { xtermModule = await import(TERMINAL_URL); }
        catch (error) { throw new Error("Terminal module failed to load: " + (error?.message || String(error))); }
        try { fitModule = await import(FIT_URL); }
        catch (error) { throw new Error("Terminal sizing module failed to load: " + (error?.message || String(error))); }
        try { mountModule = await import("/js/os/window/UnkernelWebOSMount.js"); }
        catch (error) { throw new Error("WebOS filesystem bridge failed to load: " + (error?.message || String(error))); }
        if (disposed) return;
        const style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = "https://cdn.jsdelivr.net/npm/@xterm/xterm@5.5.0/css/xterm.css";
        document.head.append(style);

        const Terminal = xtermModule.Terminal;
        const FitAddon = fitModule.FitAddon;
        terminalHost.replaceChildren();
        terminal = new Terminal({
          cursorBlink: true,
          convertEol: true,
          scrollback: 5000,
          fontFamily: 'ui-monospace, "Cascadia Code", "SFMono-Regular", Consolas, monospace',
          fontSize: 14,
          lineHeight: 1.2,
          theme: {
            background: "#171a1c",
            foreground: "#e6e6e6",
            cursor: "#f2f2f2",
            selectionBackground: "#46515d",
            black: "#171a1c",
            green: "#35d07f",
            brightGreen: "#55e69b"
          }
        });
        fitAddon = new FitAddon();
        terminal.loadAddon(fitAddon);
        terminal.open(terminalHost);
        terminal.writeln("Starting Debian GNU/Linux 13…");
        fit();
        resizeObserver = new ResizeObserver(fit);
        resizeObserver.observe(terminalHost);
        terminal.focus();

        if (typeof sdk.checkSupport === "function") {
          const support = await sdk.checkSupport();
          if (!support.ok) throw new Error((support.problems || ["Required WebAssembly features are unavailable."]).join("\n"));
        }

        // WebOS filesystem access is explicitly permissioned through the host API.
        // Networking is deliberately separate and uses the browser WebSocket API directly.
        const access = await mountModule.requestAccess(api);
        webosMount = mountModule.createMount(access);
        terminal.writeln("\r\nMounting WebOS files at /mnt/webos…");
        terminal.writeln("Connecting Debian networking through Unkernel Wisp…");

        if (typeof sdk.wispBackend !== "function") throw new Error("This Unkernel SDK build does not expose its Wisp backend.");
        // Upstream SDK expects a Wisp URL string (or comma-separated string), not an array.
        const net = sdk.wispBackend(UPSTREAM_WISP);

        terminal.writeln("Downloading kernel and attaching Debian 13…");
        vm = await sdk.createKernel({
          worker: true,
          distro: DEBIAN_IMAGE,
          memoryMiB: 768,
          disks: [{ kind: "data", template: "bundled", backend: "opfs" }],
          net,
          mounts: {
            "/mnt/webos": {
              fs: webosMount.fs,
              readOnly: !access.write
            }
          }
        });
        if (disposed) {
          try { vm.write("poweroff\n"); } catch (_) {}
          vm = null;
          return;
        }
        vm.onOutput(bytes => terminal.write(bytes));
        task = api?.processes?.register?.({
          id: "linux-guest",
          name: "Unkernel · Debian 13",
          kind: "virtual-machine",
          detail: "Linux guest with Wisp networking and a WebOS filesystem mount"
        });
        terminal.onData(data => {
          if (vm && !shuttingDown) {
            try { vm.write(data); } catch (error) { writeLine("[Input error: " + (error?.message || String(error)) + "]"); }
          }
        });
        vm.exited.then(result => {
          if (!vm || shuttingDown) return;
          vm = null;
          endTask();
          if (!disposed) {
            writeLine("[Guest exited: " + result.kind + ", code " + result.code + "]");
            terminal.focus();
          }
        }).catch(error => {
          if (!disposed) writeLine("[Guest error: " + (error?.message || String(error)) + "]");
          vm = null;
          endTask();
        });
        fit();
        terminal.focus();
      } catch (error) {
        if (!disposed) {
          if (!terminal) {
            terminalHost.textContent = "Unkernel could not start: " + (error?.message || String(error));
          } else {
            terminal.writeln("\r\n[Unkernel startup failed]");
            terminal.writeln(error?.message || String(error));
          }
        }
      }
    }

    win.addEventListener("webos:window-close", () => {
      disposed = true;
      resizeObserver?.disconnect();
      if (vm && !shuttingDown) {
        try { vm.write("poweroff\n"); } catch (_) {}
        endTask();
      }
      try { terminal?.dispose(); } catch (_) {}
      try { webosMount?.dispose?.(); } catch (_) {}
    }, { once: true });

    boot();
    return win;
  };
})();
