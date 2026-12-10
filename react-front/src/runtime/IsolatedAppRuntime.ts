type AppRecord = { id: string; name?: string; description?: string; icon?: string; jsSource?: string; css?: string };
type WindowFactory = (title: string, content: string | HTMLElement | null) => HTMLElement | null;
type AppClient = { new (appId: string): any };

const escapeScriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");

export function launchIsolatedJavaScriptApp(
  app: AppRecord,
  argument: unknown,
  createWindow: WindowFactory,
  Client: AppClient
): HTMLElement | null {
  const appId = String(app.id);
  const title = String(app.name || app.id);
  const frame = document.createElement("iframe");
  frame.className = "webos-isolated-app-frame";
  frame.title = title;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("aria-label", title + " isolated application");
  frame.style.cssText = "display:block;width:100%;height:100%;min-height:240px;border:0;background:transparent;";
  const win = createWindow(title, frame);
  if (!win) return null;

  const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), byte => byte.toString(16).padStart(2, "0")).join("");
  const client = new Client(appId);
  let disposed = false;
  const onMessage = async (event: MessageEvent) => {
    if (disposed || event.source !== frame.contentWindow) return;
    const data = event.data;
    if (!data || data.channel !== "webos-isolated-app" || data.token !== token) return;
    if (data.type === "title") {
      const nextTitle = String(data.title || title).slice(0, 100);
      const node = win.querySelector<HTMLElement>(".window-title-text");
      if (node) node.textContent = nextTitle;
      frame.title = nextTitle;
      return;
    }
    if (data.type !== "request" || !Number.isSafeInteger(data.id) || typeof data.method !== "string") return;
    const respond = (ok: boolean, value?: unknown, error?: unknown) => {
      if (disposed) return;
      frame.contentWindow?.postMessage({
        channel: "webos-isolated-app", token, type: "response", id: data.id,
        ok, value, error: error instanceof Error ? error.message : error ? String(error) : undefined
      }, "*");
    };
    try {
      const args = Array.isArray(data.args) ? data.args : [];
      let value: unknown;
      switch (data.method) {
        case "filesystem.list": value = await client.filesystem.list(String(args[0] || "/")); break;
        case "filesystem.read": value = await client.filesystem.read(String(args[0] || "/")); break;
        case "filesystem.readBinary": value = await client.filesystem.readBinary(String(args[0] || "/")); break;
        case "filesystem.writeText": value = await client.filesystem.writeText(String(args[0] || ""), String(args[1] ?? "")); break;
        case "filesystem.makeDirectory": value = await client.filesystem.makeDirectory(String(args[0] || "")); break;
        case "filesystem.remove": value = await client.filesystem.remove(String(args[0] || "")); break;
        case "filesystem.copy": value = await client.filesystem.copy(String(args[0] || ""), String(args[1] || "")); break;
        case "filesystem.move": value = await client.filesystem.move(String(args[0] || ""), String(args[1] || "")); break;
        case "storage.get": value = await client.storage.app.get(String(args[0] || "")); break;
        case "storage.set": value = await client.storage.app.set(String(args[0] || ""), args[1]); break;
        case "storage.delete": value = await client.storage.app.delete(String(args[0] || "")); break;
        case "storage.keys": value = await client.storage.app.keys(); break;
        case "storage.clear": value = await client.storage.app.clear(); break;
        case "storage.estimate": value = await client.storage.app.estimate(); break;
        case "permissions.request": value = await client.permissions.request(String(args[0] || ""), String(args[1] || "")); break;
        case "permissions.query": value = client.permissions.query(String(args[0] || "")); break;
        case "notifications.notify": value = await client.notifications.notify(String(args[0] || title), String(args[1] || ""), args[2] || {}); break;
        default: throw new Error("This SparkOS host capability is not available to isolated apps: " + data.method);
      }
      respond(true, value);
    } catch (error) {
      respond(false, undefined, error);
    }
  };
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("message", onMessage);
    observer.disconnect();
  };
  const observer = new MutationObserver(() => { if (!win.isConnected) cleanup(); });
  observer.observe(document.getElementById("window-workspace") || document.body, { childList: true, subtree: true });
  win.addEventListener("webos:window-close", cleanup, { once: true });
  window.addEventListener("message", onMessage);

  const bootstrap = `
    (() => {
      const token = ${escapeScriptJson(token)};
      const app = ${escapeScriptJson({ id: appId, name: title, description: String(app.description || "") })};
      const argument = ${escapeScriptJson(argument ?? null)};
      const source = ${escapeScriptJson(String(app.jsSource || ""))};
      const pending = new Map(); let sequence = 0;
      const request = (method, ...args) => new Promise((resolve, reject) => {
        const id = ++sequence; pending.set(id, { resolve, reject });
        parent.postMessage({ channel: "webos-isolated-app", token, type: "request", id, method, args }, "*");
      });
      addEventListener("message", event => {
        if (event.source !== parent || event.data?.channel !== "webos-isolated-app" || event.data?.token !== token || event.data?.type !== "response") return;
        const item = pending.get(event.data.id); if (!item) return; pending.delete(event.data.id);
        event.data.ok ? item.resolve(event.data.value) : item.reject(new Error(event.data.error || "SparkOS host request failed."));
      });
      const titleWindow = (nextTitle, content) => {
        parent.postMessage({ channel: "webos-isolated-app", token, type: "title", title: String(nextTitle || app.name) }, "*");
        if (content !== undefined) {
          if (typeof content === "string") document.body.innerHTML = content;
          else if (content instanceof Node) document.body.replaceChildren(content);
        }
        return window;
      };
      window.createWindow = titleWindow;
      const api = Object.freeze({
        app, argument, log: (...values) => console.log("[WebOS app]", ...values),
        windows: Object.freeze({ create: titleWindow }),
        ui: Object.freeze({ createElement: (tag, options = {}, children = []) => {
          if (!/^(div|section|article|header|footer|main|p|span|button|input|textarea|pre|code|ul|ol|li|label|h[1-6])$/.test(tag)) throw new Error("Unsupported UI element.");
          const node = document.createElement(tag);
          if (typeof options.className === "string") node.className = options.className;
          if (typeof options.text === "string") node.textContent = options.text;
          for (const [key, value] of Object.entries(options)) if (key !== "className" && key !== "text" && !key.startsWith("on") && (typeof value === "string" || typeof value === "number")) node.setAttribute(key, String(value));
          for (const child of children) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
          return node;
        }}),
        filesystem: Object.freeze({
          list: path => request("filesystem.list", path), read: path => request("filesystem.read", path),
          readBinary: path => request("filesystem.readBinary", path), writeText: (path, value) => request("filesystem.writeText", path, value),
          makeDirectory: path => request("filesystem.makeDirectory", path), remove: path => request("filesystem.remove", path),
          copy: (from, to) => request("filesystem.copy", from, to), move: (from, to) => request("filesystem.move", from, to)
        }),
        storage: Object.freeze({ get: key => request("storage.get", key), set: (key, value) => request("storage.set", key, value),
          delete: key => request("storage.delete", key), keys: () => request("storage.keys"), clear: () => request("storage.clear"), estimate: () => request("storage.estimate") }),
        permissions: Object.freeze({ request: (permission, reason) => request("permissions.request", permission, reason), query: permission => request("permissions.query", permission) }),
        notifications: Object.freeze({ notify: (title, message, options) => request("notifications.notify", title, message, options) })
      });
      const style = ${escapeScriptJson(String(app.css || ""))};
      if (style) { const node = document.createElement("style"); node.textContent = style; document.head.append(node); }
      const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
      Promise.resolve().then(() => new AsyncFunction("api", "argument", source)(api, argument)).then(result => {
        if (result instanceof Node && result.parentNode !== document.body) document.body.append(result);
      }).catch(error => {
        const panel = document.createElement("pre"); panel.setAttribute("role", "alert");
        panel.textContent = "Application error: " + (error?.message || String(error)); document.body.replaceChildren(panel);
        console.error(error);
      });
    })();
  `;
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'"><style>html,body{margin:0;min-height:100%;font:14px system-ui,sans-serif;color:CanvasText;background:Canvas}body{padding:14px;box-sizing:border-box}button,input,textarea{font:inherit}button{cursor:pointer}</style></head><body><script>${bootstrap}<\/script></body></html>`;
  return win;
}
