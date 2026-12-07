# WebOS Core 2.0 API

This guide describes the TypeScript compatibility API currently passed to registered application handlers. The runtime is evolving; verify optional browser capabilities before using them.

## Application handler

The app registry invokes a registered function with a WebOSAppClient and optional launch argument. Return a window element from api.windows.create. Async handlers are supported.

    function launchDemo(api, argument) {
      const panel = api.ui.createElement("section", {
        className: "demo-panel",
        text: "WebOS application ready"
      });
      const button = api.ui.createElement("button", { text: "Show device information" });
      button.addEventListener("click", async () => {
        await api.notifications.notify("Demo", JSON.stringify(api.system.getInfo()));
      });
      panel.append(button);
      return api.windows.create("Demo App", panel);
    }

## App client namespaces

### Permissions

- api.permissions.request(permission, reason?) — ask for app-level consent.
- api.permissions.query(permission) — returns "granted", "denied", or "prompt".
- api.permissions.revoke(permission) — clear a saved decision.
- api.require(permission, reason?), api.requestPermission(...), and api.getPermissionState(permission) are convenience methods.

Permission names currently used by the compatibility API include:
- filesystem.read, filesystem.write, filesystem.delete
- clipboard.read, clipboard.write
- location, notifications
- storage.app, storage.persist, storage.opfs
- network.resolve

### Filesystem

Prefer the permission-aware api.filesystem namespace or api.fs() wrapper:

- list(path?)
- read(path), readBinary(path)
- writeText(path, text), writeBinary(path, data, mimeType?)
- makeDirectory(path), remove(path)
- copy(from, to), move(from, to), exists(path)

The filesystem is backed by the same profile-scoped IndexedDB service used by Explorer. Binary writes accept a Blob, ArrayBuffer, or Uint8Array.

### Windows and UI

- api.windows.create(title, content) creates a window using the shared WebOS window manager.
- api.windows.focus(element) focuses a window.
- api.ui.createElement(tag, options?, children?) creates a DOM element. Allowed tags are intentionally limited; attach event listeners directly to the returned element.

### Clipboard and location

- api.clipboard.readText(), api.clipboard.writeText(text)
- api.geolocation.getCurrentPosition(options?), api.getCurrentPosition(options?)

Both use browser APIs and remain subject to browser permission and secure-context requirements.

### System and hardware

- api.system.getInfo() returns WebOS version, browser platform, form factor, and active profile.
- api.system.capabilities() reports available browser capabilities.
- api.hardware.capabilities()
- api.hardware.requestUSB(filters)
- api.hardware.requestSerial(options?)
- api.hardware.requestHID(filters)
- api.hardware.requestBluetooth(options?)
- api.hardware.requestGPU(), gpuInfo()
- api.hardware.codecSupport(kind, config)
- api.hardware.requestXR(mode, options?)

Hardware methods use the browser's native device chooser where available. Call chooser methods directly from a user gesture; do not place an extra WebOS dialog before a browser chooser because that can consume transient user activation.

### Storage and processes

- api.storage.app.get/set/delete/keys/clear/estimate provides small per-app key/value storage scoped by WebOS profile.
- api.storage.estimate(), persist(), and openPrivateRoot() expose browser storage estimates, persistent-storage requests, and Origin Private File System where supported.
- api.processes.register(info), list(), and subscribe(callback) track tasks explicitly registered by WebOS apps. This is not a host operating-system process manager.

### Network and notifications

- api.network.isOnline(), onChange(callback), and resolve(hostname).
- api.notifications.notify(title, message, options?) and api.notify(...).

Network resolution uses the WebOS API endpoint and does not bypass CORS, browser origin rules, or host network policy.

## Registry

window.WebOSAppRegistry exposes:
- all()
- register(definition)
- launch(id, argument?)
- render()
- unregister(id)
- isBuiltin(id)
- exportManifest(), downloadManifest(), validateManifest(data)
- restoreWindows()

Built-in IDs are reserved and cannot be replaced by installed packages.

## WASM packages

window.WebOSWASM provides package and module operations used by App Creator and WASM Lab, including installProject, importProject, exportProject, listApps, uninstallApp, saveModule, getModule, and listModules. The package executor is currently a retained JavaScript compatibility bridge; the React app registry and API client are TypeScript. A complete TypeScript worker port remains outstanding.

## Security boundary

The permission prompts are cooperative application API controls, not a sandbox. JavaScript handlers run in the WebOS page context and can access origin-level browser capabilities. Do not install untrusted JavaScript packages. WebAssembly packages execute through the compatibility worker, but their imports and filesystem access still depend on the host bridge. A hardened isolated app execution model is required before treating third-party apps as untrusted.
