/* Unkernel: an independent Linux guest app hosted inside the WebOS window system. */
(() => {
  "use strict";

  const SDK_URL = "https://esm.sh/unkernel@0.3.0-261130-3ef745b/web";
  const DEBIAN_IMAGE = "https://mirror.unkernel.dev/github/pithings/unkernel/releases/download/v0.3.0-261130-3ef745b/debian.erofs";
  const make = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = String(value);
    return node;
  };

  window.openUnkernel = function(api) {
    if (typeof closeLauncher === "function") closeLauncher();

    const root = make("section", "unkernel-app");
    const header = make("header", "unkernel-header");
    const heading = make("div", "unkernel-heading");
    heading.append(make("strong", "", "Unkernel Linux"), make("small", "", "Debian 13 · WebAssembly guest · separate from WebOS"));
    const status = make("span", "unkernel-status", "Not started");
    status.dataset.state = "idle";
    header.append(heading, status);

    const intro = make("p", "unkernel-intro", "A separate Debian environment running in a Web Worker. Its Linux filesystem and processes are not the WebOS filesystem or runtime.");
    const apiInfo = make("div", "unkernel-api-info");
    const webosInfo = make("article", "unkernel-api-card");
    webosInfo.append(make("strong", "", "WebOS API"), make("span", "", "Window lifecycle and task registration use the WebOS app API."));
    const browserInfo = make("article", "unkernel-api-card");
    browserInfo.append(make("strong", "", "Direct browser APIs"), make("span", "", "The guest SDK uses browser Workers, WebAssembly, OPFS and browser storage directly. These are not routed through the WebOS permission layer."));
    apiInfo.append(webosInfo, browserInfo);

    const toolbar = make("div", "unkernel-toolbar");
    const startButton = make("button", "unkernel-button primary", "Start Debian 13");
    const stopButton = make("button", "unkernel-button", "Shut down");
    stopButton.disabled = true;
    const clearButton = make("button", "unkernel-button", "Clear output");
    toolbar.append(startButton, stopButton, clearButton);

    const terminal = make("pre", "unkernel-terminal", "Unkernel is stopped. Select Start Debian 13 to boot the guest.\n");
    terminal.setAttribute("aria-label", "Debian terminal output");
    const commandRow = make("form", "unkernel-command-row");
    const prompt = make("span", "unkernel-prompt", "debian $");
    const command = make("input", "unkernel-command");
    command.type = "text";
    command.autocomplete = "off";
    command.spellcheck = false;
    command.placeholder = "Enter a Debian command…";
    command.disabled = true;
    const send = make("button", "unkernel-button primary", "Run");
    send.type = "submit";
    send.disabled = true;
    commandRow.append(prompt, command, send);

    const foot = make("p", "unkernel-footnote", "Networking is disabled by default. Debian's approximately 57 MB read-only base image is fetched on first boot using HTTP range requests; persistent guest changes use browser-managed OPFS storage. Browser support and available storage vary.");
    root.append(header, intro, apiInfo, toolbar, terminal, commandRow, foot);

    const win = createWindow("Unkernel · Debian 13", root);
    if (!win) return null;
    win.classList.add("UnkernelWindow");
    win.style.width = Math.min(960, Math.max(560, window.innerWidth - 48)) + "px";
    win.style.height = Math.min(680, Math.max(420, window.innerHeight - 120)) + "px";
    win.style.left = Math.max(16, (window.innerWidth - parseInt(win.style.width, 10)) / 2) + "px";
    win.style.top = "64px";

    let vm = null;
    let task = null;
    let starting = false;
    let shuttingDown = false;
    const decoder = new TextDecoder();
    const setStatus = (label, state) => { status.textContent = label; status.dataset.state = state; };
    const appendOutput = value => {
      terminal.textContent += value;
      if (terminal.textContent.length > 250000) terminal.textContent = terminal.textContent.slice(-200000);
      terminal.scrollTop = terminal.scrollHeight;
    };
    const setRunning = running => {
      command.disabled = !running;
      send.disabled = !running;
      stopButton.disabled = !running;
      startButton.disabled = running || starting;
    };
    const endTask = () => { try { task?.end?.(); } catch (_) {} task = null; };

    async function shutdown() {
      if (!vm || shuttingDown) return;
      shuttingDown = true;
      setStatus("Shutting down…", "busy");
      setRunning(false);
      try {
        vm.write("poweroff\n");
        await Promise.race([vm.exited, new Promise(resolve => setTimeout(resolve, 5000))]);
      } catch (_) {}
      vm = null;
      shuttingDown = false;
      endTask();
      setStatus("Stopped", "idle");
      appendOutput("\n[Unkernel guest stopped]\n");
      startButton.disabled = false;
    }

    startButton.addEventListener("click", async () => {
      if (vm || starting) return;
      starting = true;
      startButton.disabled = true;
      setStatus("Checking browser support…", "busy");
      terminal.textContent = "";
      try {
        if (!window.isSecureContext) throw new Error("Unkernel requires a secure browser context (HTTPS or localhost).");
        if (!navigator.storage?.getDirectory) throw new Error("This browser does not provide the Origin Private File System (OPFS) required for persistent guest storage.");
        const sdk = await import(SDK_URL);
        if (typeof sdk.checkSupport === "function") {
          const support = await sdk.checkSupport();
          if (!support.ok) throw new Error((support.problems || ["Required WebAssembly features are unavailable."]).join("\n"));
        }
        setStatus("Downloading kernel and Debian image…", "busy");
        appendOutput("Preparing Unkernel SDK and Debian 13 image…\n");
        vm = await sdk.createKernel({
          worker: true,
          distro: DEBIAN_IMAGE,
          memoryMiB: 768,
          disks: [{ kind: "data", template: "bundled", backend: "opfs" }]
        });
        vm.onOutput(bytes => appendOutput(decoder.decode(bytes, { stream: true })));
        task = api?.processes?.register?.({ id: "linux-guest", name: "Unkernel · Debian 13", kind: "virtual-machine", detail: "Linux guest running in a Web Worker" });
        setStatus("Running Debian 13", "running");
        setRunning(true);
        appendOutput("\n[Debian 13 is ready]\n");
        vm.exited.then(result => {
          if (!vm || shuttingDown) return;
          vm = null;
          endTask();
          setRunning(false);
          setStatus("Exited (" + result.kind + ")", "idle");
          appendOutput("\n[Guest exited: " + result.kind + ", code " + result.code + "]\n");
          startButton.disabled = false;
        }).catch(error => {
          if (!vm || shuttingDown) return;
          vm = null;
          endTask();
          setRunning(false);
          setStatus("Guest error", "error");
          appendOutput("\n[Guest error: " + (error?.message || String(error)) + "]\n");
          startButton.disabled = false;
        });
      } catch (error) {
        vm = null;
        endTask();
        setStatus("Could not start", "error");
        appendOutput("\n[Unkernel startup failed]\n" + (error?.stack || error?.message || String(error)) + "\n");
        startButton.disabled = false;
      } finally {
        starting = false;
      }
    });

    stopButton.addEventListener("click", shutdown);
    clearButton.addEventListener("click", () => { terminal.textContent = ""; });
    commandRow.addEventListener("submit", event => {
      event.preventDefault();
      if (!vm || !command.value.trim()) return;
      const line = command.value;
      command.value = "";
      try { vm.write(line + "\n"); }
      catch (error) { appendOutput("\n[Input error: " + (error?.message || String(error)) + "]\n"); }
    });
    win.addEventListener("webos:window-close", () => {
      if (vm && !shuttingDown) {
        try { vm.write("poweroff\n"); } catch (_) {}
        endTask();
      }
    }, { once: true });

    return win;
  };
})();
