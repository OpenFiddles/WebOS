/* WebOS cooperative permission broker. Not a JavaScript sandbox. */
(() => {
  const catalog = {
    "filesystem.read": ["Read WebOS files", "Read files and folders in the WebOS virtual filesystem."],
    "filesystem.write": ["Create and edit WebOS files", "Create folders and write text files in WebOS storage."],
    "filesystem.delete": ["Delete WebOS files", "Remove files or folders from WebOS storage."],
    "notifications": ["Show WebOS notifications", "Display notifications in the WebOS desktop."],
    "geolocation": ["Access device location", "Request device location through the host browser."],
    "clipboard.read": ["Read clipboard text", "Read text from the system clipboard when permitted."],
    "clipboard.write": ["Write clipboard text", "Copy text to the system clipboard when permitted."],
    "hardware.usb": ["Connect to USB devices", "Open the browser device chooser for a USB peripheral."],
    "hardware.serial": ["Connect to serial devices", "Open the browser device chooser for a serial port."],
    "hardware.hid": ["Connect to HID devices", "Open the browser device chooser for a supported HID peripheral."],
    "hardware.bluetooth": ["Connect to Bluetooth devices", "Open the browser chooser for a nearby Bluetooth peripheral."],
    "hardware.gpu": ["Use GPU compute and rendering", "Request a WebGPU adapter and device."],
    "hardware.xr": ["Start an XR session", "Request an immersive session using the host browser."],
    "media.codecs": ["Use media codecs", "Inspect WebCodecs encoder or decoder support."],
    "storage.opfs": ["Access private app storage", "Open WebOS origin-private storage."],
    "storage.persist": ["Keep WebOS storage persistent", "Ask the browser to protect site storage from automatic eviction."],
    "storage.app": ["Use private app storage", "Read and write this app’s separate persistent data namespace."],
    "network.resolve": ["Resolve internet hostnames", "Use the WebOS network service to resolve public DNS hostnames."]
  };
  const decisions = new Map();
  const STORAGE_KEY = "webos-permission-decisions-v1";
  const key = (app, permission) => String(app) + ":" + permission;
  try {
    const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||"{}");
    Object.entries(saved).forEach(([id,state])=>{if((state==="granted"||state==="denied")&&id.length<180)decisions.set(id,state);});
  } catch (_) {}
  function persist(){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(Object.fromEntries(decisions)));}catch(error){console.warn("[WebOS Permissions] Could not persist decisions:",error);}}
  function query(app, permission) {
    if (!catalog[permission]) return "unavailable";
    return decisions.get(key(app, permission)) || "prompt";
  }
  function request(app, permission, reason) {
    if (!catalog[permission]) return Promise.reject(new Error("Unknown WebOS permission: " + permission));
    const id = key(app, permission), state = decisions.get(id);
    if (state === "granted") return Promise.resolve(true);
    if (state === "denied") return Promise.reject(new Error("Permission denied: " + permission));
    return new Promise((resolve, reject) => {
      const overlay = document.createElement("div");
      overlay.className = "webos-permission-overlay";
      const dialog = document.createElement("section");
      dialog.className = "webos-permission-dialog";
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      const appName = document.createElement("div");
      appName.className = "webos-permission-app";
      appName.textContent = "Permission request · " + String(app);
      const title = document.createElement("h2");
      title.textContent = catalog[permission][0];
      const message = document.createElement("p");
      message.textContent = String(reason || catalog[permission][1]);
      const detail = document.createElement("p");
      detail.textContent = catalog[permission][1];
      const actions = document.createElement("div");
      actions.className = "webos-permission-actions";
      const deny = document.createElement("button");
      deny.type = "button"; deny.textContent = "Deny";
      const allow = document.createElement("button");
      allow.type = "button"; allow.dataset.allow = "true"; allow.textContent = "Allow";
      actions.append(deny, allow);
      dialog.append(appName, title, message, detail, actions);
      overlay.appendChild(dialog);
      document.body.appendChild(overlay);
      let settled = false;
      const finish = allowed => {
        if (settled) return;
        settled = true;
        decisions.set(id, allowed ? "granted" : "denied");
        persist();
        overlay.remove();
        if (allowed) resolve(true);
        else reject(new Error("Permission denied: " + permission));
      };
      deny.addEventListener("click", () => finish(false));
      allow.addEventListener("click", () => finish(true));
      overlay.addEventListener("keydown", event => { if (event.key === "Escape") finish(false); });
      allow.focus();
    });
  }
  function revoke(app, permission) { const changed=decisions.delete(key(app, permission)); if(changed)persist(); return true; }
  function reset(app){const prefix=String(app)+":";let changed=false;for(const id of [...decisions.keys()])if(id.startsWith(prefix)){decisions.delete(id);changed=true;}if(changed)persist();return changed;}
  function list(app) {
    return Object.keys(catalog).map(permission => ({ permission, label: catalog[permission][0], state: query(app, permission) }));
  }
  window.WebOSPermissions = Object.freeze({ request, query, revoke, reset, list, available: Object.freeze(Object.keys(catalog)) });
})();