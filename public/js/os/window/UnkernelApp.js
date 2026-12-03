/* Unkernel: native-feeling terminal front end for the independent Debian guest. */
(() => {
  "use strict";

  // Load the published browser ESM artifact directly; its adjacent WASM file resolves relative to this URL.
  const SDK_URL = "https://unpkg.com/unkernel@0.3.0-261130-3ef745b/dist/web.mjs";
  const TERMINAL_URL = "https://esm.sh/@xterm/xterm@5.5.0";
  const FIT_URL = "https://esm.sh/@xterm/addon-fit@0.10.0";
  const DEBIAN_IMAGE = "https://mirror.unkernel.dev/github/pithings/unkernel/releases/download/v0.3.0-261130-3ef745b/debian.erofs";
  const UPSTREAM_WISP = "wss://wisp.unkernel.dev/";
  const DEFAULT_CONFIG = { cpus: 1, memoryMiB: 768, wispServers: UPSTREAM_WISP, network: true, worker: true, jit: true };
  const readConfig = () => { try { return { ...DEFAULT_CONFIG, ...JSON.parse(localStorage.getItem("webos-unkernel-settings") || "{}") }; } catch (_) { return { ...DEFAULT_CONFIG }; } };
  // Debian mirrors are served over HTTP in the guest; fetchRoutes upgrades these
  // requests to HTTPS through the page, as Unkernel documents.
  const DEBIAN_HTTP_ROUTES = {
    "deb.debian.org": "https://deb.debian.org",
    "security.debian.org": "https://security.debian.org",
    "ftp.debian.org": "https://ftp.debian.org"
  };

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
         mountModule = window.WebOSUnkernelMount;
        if (!mountModule?.requestAccess || !mountModule?.createMount) throw new Error("WebOS filesystem bridge did not initialize. Refresh WebOS and try again.");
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
        // Unkernel networking remains independent; WebOS only supplies an optional DNS helper.
        const access = await mountModule.requestAccess(api);
        await window.WebOSFileSystem.makeDirectory("/Linux");
        webosMount = mountModule.createMount(access);
        terminal.writeln("\r\nMounting WebOS files at /mnt/webos…");
        terminal.writeln("Connecting Debian networking through Unkernel Wisp…");

        // Unkernel retains independent WISP networking. WebOS DNS is an optional
        // preferred resolver; direct browser DoH remains a fallback if the host API is unavailable.
        const resolveWithDoH = async name => {
          const resolvers = [
            "https://dns.google/resolve?name=" + encodeURIComponent(name) + "&type=A",
            "https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(name) + "&type=A"
          ];
          let lastError;
          for (const endpoint of resolvers) {
            try {
              const response = await fetch(endpoint, { headers: { Accept: "application/dns-json" }, cache: "no-store", signal: AbortSignal.timeout(7000) });
              if (!response.ok) throw new Error("DNS resolver returned HTTP " + response.status);
              const answer = await response.json();
              if (answer.Status !== 0) throw new Error("DNS lookup failed for " + name + " (status " + answer.Status + ")");
              const record = (answer.Answer || []).find(item => item.type === 1 && /^(?:\d{1,3}\.){3}\d{1,3}$/.test(item.data));
              if (record) return record.data;
              throw new Error("No IPv4 address was returned for " + name);
            } catch (error) { lastError = error; }
          }
          throw new Error(lastError?.message || "DNS-over-HTTPS failed.");
        };
        const resolveIPv4 = async hostname => {
          const name = String(hostname || "").trim().toLowerCase().replace(/\.$/, "");
          if (!name || name.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) {
            throw new Error("Invalid DNS hostname: " + name);
          }
          try {
            const response = await fetch("/api/network/v1/resolve", {
              method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
              cache: "no-store", body: JSON.stringify({ hostname: name }), signal: AbortSignal.timeout(7000)
            });
            const result = await response.json();
            if (!response.ok || !result.ok || !Array.isArray(result.addresses) || !result.addresses.length) {
              throw new Error(result.message || "WebOS DNS service did not return an address.");
            }
            return result.addresses[0];
          } catch (apiError) {
            try { return await resolveWithDoH(name); }
            catch (fallbackError) {
              throw new Error("DNS resolution failed for " + name + ". WebOS API: " + (apiError?.message || "unavailable") + "; direct resolver: " + (fallbackError?.message || "unavailable"));
            }
          }
        };
        if (typeof sdk.wispBackend !== "function") {
          throw new Error("This Unkernel SDK build does not expose wispBackend().");
        }
        const config = readConfig();
        // Split only on actual line breaks or commas. Do not split on the
        // letter "n" or backslashes; that corrupts hostnames such as "unkernel".
        const configuredWisp = String(config.wispServers || UPSTREAM_WISP)
          .split(/[\r\n,]+/).map(x => x.trim()).filter(Boolean);
        const wispServers = configuredWisp.length ? configuredWisp : [UPSTREAM_WISP];
        const useWorker = config.worker !== false;
        // Worker kernels require a structured, cloneable network spec. A live
        // NetBackend (or the page-side fetchRoutes wrapper) cannot cross workers.
        // The worker constructs its own WISP backend from this specification.
        const workerNetSpec = { kind: "net", backend: { kind: "wisp", servers: wispServers } };
        const pageWispNet = !useWorker && config.network
          ? sdk.wispBackend(wispServers, { lookup: resolveIPv4 })
          : undefined;
        const pageNet = !useWorker && config.network
          ? (typeof sdk.fetchRoutes === "function" ? sdk.fetchRoutes(pageWispNet, DEBIAN_HTTP_ROUTES) : pageWispNet)
          : undefined;
        const net = !config.network ? undefined : (useWorker ? workerNetSpec : pageNet);
        terminal.writeln(config.network ? "WISP relay: " + wispServers.join(", ") : "Guest networking disabled by Settings.");
        terminal.writeln("Debian HTTP mirrors: " + (!config.network ? "networking disabled" : useWorker ? "routed through the worker WISP backend" : typeof sdk.fetchRoutes === "function" ? "page-routed over HTTPS" : "using WISP"));

        terminal.writeln("Downloading kernel and attaching Debian 13…");
        window.WebOSUnkernelRuntime = {
          getConfig: () => ({ ...config, wispServers: configuredWisp.join(",") }),
          getStats: () => { try { return vm?.stats?.() || null; } catch (_) { return null; } },
          getTelemetry: async () => {
            if (!vm || typeof vm.exec !== "function") return null;
            const read = async (file) => {
              const result = await vm.exec("cat", [file]);
              const value = result?.stdout;
              return value instanceof Uint8Array ? new TextDecoder().decode(value) : String(value || "");
            };
            try {
              const [cpuStat, memInfo, loadAvg] = await Promise.all([
                read("/proc/stat"), read("/proc/meminfo"), read("/proc/loadavg")
              ]);
              return { cpuStat, memInfo, loadAvg, sampledAt: Date.now() };
            } catch (_) { return null; }
          },
          isRunning: () => !!vm,
          getState: () => ({ running: !!vm, cpus: config.cpus, memoryMiB: config.memoryMiB, wispServers: configuredWisp.join(",") })
        };
        vm = await sdk.createKernel({
          worker: useWorker,
          cpus: Math.max(1, Math.min(16, Number(config.cpus) || 1)),
          distro: DEBIAN_IMAGE,
          memoryMiB: Math.max(128, Math.min(4096, Number(config.memoryMiB) || 768)),
          jit: config.jit !== false,
          disks: [{ kind: "data", template: "bundled", backend: "opfs" }],
          net,
          mounts: {
            "/mnt/webos": webosMount.fs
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
      if (window.WebOSUnkernelRuntime) window.WebOSUnkernelRuntime = null;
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
