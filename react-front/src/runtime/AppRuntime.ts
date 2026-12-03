type AppDefinition = {
  id: string;
  name?: string;
  description?: string;
  icon?: string;
  dock?: boolean;
  handler?: string | ((api: unknown, argument?: unknown) => unknown);
  [key: string]: unknown;
};
type LegacyRegistry = {
  all: () => AppDefinition[];
  isBuiltin?: (id: string) => boolean;
  register?: (definition: AppDefinition) => void;
};
type AppRegistry = {
  all: () => AppDefinition[];
  register: (definition: AppDefinition) => void;
  launch: (id: string, argument?: unknown) => unknown;
  render: () => void;
  unregister: (id: string) => boolean;
  isBuiltin: (id: string) => boolean;
  exportManifest: () => Record<string, unknown>;
  downloadManifest: () => Record<string, unknown>;
  validateManifest: (data: any) => AppDefinition[];
};
declare global {
  interface Window {
    WebOSAppRegistry?: AppRegistry;
    WebOSAppClient?: new (appId: string) => unknown;
    createWindow?: (title: string, content: string | HTMLElement) => HTMLElement | null;
    focusWindow?: (win: HTMLElement) => void;
  }
}

const windowSelector = "#window-workspace .window-shell";
const appDefinitions = new Map<string, AppDefinition>();
const inFlightLaunches = new Map<string, Promise<unknown>>();
const builtInIds = new Set<string>();

function publishApps() {
  window.dispatchEvent(new CustomEvent("webos:apps-changed", {
    detail: { apps: [...appDefinitions.values()].map(app => ({ ...app, builtin: builtInIds.has(app.id) })) }
  }));
}
function focusExisting(win: HTMLElement) {
  win.classList.remove("is-minimized", "is-closing");
  win.inert = false;
  win.removeAttribute("aria-hidden");
  window.focusWindow?.(win);
  window.dispatchEvent(new CustomEvent("webos:windows-changed"));
}
function windowsForApp(id: string) {
  return [...document.querySelectorAll<HTMLElement>(windowSelector)].filter(win => win.dataset.webosAppId === id && !win.classList.contains("is-closing"));
}
function findNewWindow(before: Set<Element>) {
  return [...document.querySelectorAll<HTMLElement>(windowSelector)].find(win => !before.has(win)) || null;
}
function tagLaunchResult(result: unknown, id: string, before: Set<Element>) {
  const direct = result instanceof HTMLElement && result.matches(".window-shell") ? result : null;
  const win = direct || findNewWindow(before);
  if (win) {
    win.dataset.webosAppId = id;
    window.dispatchEvent(new CustomEvent("webos:windows-changed"));
    return win;
  }
  return result;
}
function showLaunchError(title: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  console.error("[WebOS App Runtime] Launch failed:", title, error);
  const content = document.createElement("p");
  content.className = "webos-app-launch-error";
  content.textContent = "The app could not start: " + message;
  window.createWindow?.(title + " — Error", content);
}
function manifestFromApps() {
  return {
    format: "webos-app-registry-manifest",
    version: 1,
    generatedAt: new Date().toISOString(),
    apps: [...appDefinitions.values()].map(app => ({
      id: app.id, name: app.name || app.id, description: app.description || "",
      icon: app.icon || "▣", dock: !!app.dock, version: String(app.version || "1.0.0"),
      runtimeType: app.runtimeType || "js", entry: app.entry || "",
      permissions: Array.isArray(app.permissions) ? app.permissions : []
    }))
  };
}

export function installAppRuntime() {
  const previous = window.WebOSAppRegistry as unknown as LegacyRegistry | undefined;
  const initialApps = previous?.all?.() || [];
  initialApps.forEach(app => {
    if (app && typeof app.id === "string" && app.id.trim()) {
      appDefinitions.set(app.id, Object.freeze({ ...app }));
      if (app.builtin || previous?.isBuiltin?.(app.id)) builtInIds.add(app.id);
    }
  });

  const register = (definition: AppDefinition) => {
    if (!definition || typeof definition !== "object" || typeof definition.id !== "string" || !definition.id.trim()) {
      throw new TypeError("App registration requires a non-empty id.");
    }
    const id = definition.id.trim();
    appDefinitions.set(id, Object.freeze({ ...definition, id }));
    publishApps();
  };
  const all = () => [...appDefinitions.values()].map(app => ({ ...app, builtin: builtInIds.has(app.id) }));
  const render = () => publishApps();
  const isBuiltin = (id: string) => builtInIds.has(String(id));
  const unregister = (id: string) => {
    const appId = String(id);
    if (isBuiltin(appId) || !appDefinitions.has(appId)) return false;
    windowsForApp(appId).forEach(win => win.querySelector<HTMLButtonElement>(".win-btn.close, .close")?.click());
    appDefinitions.delete(appId);
    publishApps();
    return true;
  };
  const launch = (id: string, argument?: unknown): unknown => {
    const appId = String(id);
    const definition = appDefinitions.get(appId);
    if (!definition) {
      console.warn("[WebOS App Runtime] Unknown app:", appId);
      return null;
    }
    const existing = windowsForApp(appId).find(win => !win.classList.contains("is-minimized"));
    if (existing) {
      focusExisting(existing);
      return existing;
    }
    const minimized = windowsForApp(appId).find(win => win.classList.contains("is-minimized"));
    if (minimized) {
      focusExisting(minimized);
      return minimized;
    }
    const pending = inFlightLaunches.get(appId);
    if (pending) return pending;

    let handler: unknown = definition.handler;
    if (typeof handler === "string") handler = (window as unknown as Record<string, unknown>)[handler];
    if (typeof handler !== "function") {
      const error = new Error("The app handler is not loaded. Refresh WebOS and try again.");
      showLaunchError(String(definition.name || appId), error);
      return null;
    }
    if (typeof window.WebOSAppClient !== "function") {
      showLaunchError(String(definition.name || appId), new Error("The WebOS app API is unavailable."));
      return null;
    }

    const before = new Set(document.querySelectorAll(windowSelector));
    try {
      const api = new window.WebOSAppClient(appId);
      const result = (handler as (api: unknown, argument?: unknown) => unknown)(api, argument);
      if (result && typeof (result as Promise<unknown>).then === "function") {
        const task = Promise.resolve(result)
          .then(value => tagLaunchResult(value, appId, before))
          .catch(error => { showLaunchError(String(definition.name || appId), error); return null; })
          .finally(() => inFlightLaunches.delete(appId));
        inFlightLaunches.set(appId, task);
        return task;
      }
      return tagLaunchResult(result, appId, before);
    } catch (error) {
      showLaunchError(String(definition.name || appId), error);
      return null;
    }
  };
  const exportManifest = () => manifestFromApps();
  const downloadManifest = () => {
    const data = exportManifest();
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "webos-app-registry.json";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
    return data;
  };
  const validateManifest = (data: any): AppDefinition[] => {
    if (!data || data.format !== "webos-app-registry-manifest" || data.version !== 1 || !Array.isArray(data.apps)) {
      throw new TypeError("Unsupported WebOS app registry manifest.");
    }
    if (data.apps.length > 500) throw new RangeError("Manifest contains too many app records.");
    const ids = new Set<string>();
    return data.apps.map((app: any) => {
      const id = String(app?.id || "").trim();
      if (!/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(id) || ids.has(id)) throw new TypeError("Invalid or duplicate app ID: " + id);
      ids.add(id);
      return {
        id, name: String(app.name || id).slice(0, 80), description: String(app.description || "").slice(0, 500),
        icon: String(app.icon || "▣").slice(0, 8), dock: !!app.dock, version: String(app.version || "1.0.0"),
        runtimeType: String(app.runtimeType || "js"), entry: String(app.entry || ""),
        permissions: Array.isArray(app.permissions) ? app.permissions.map((value: unknown) => String(value).slice(0, 80)).slice(0, 32) : []
      };
    });
  };

  window.WebOSAppRegistry = Object.freeze({ all, register, launch, render, unregister, isBuiltin, exportManifest, downloadManifest, validateManifest });
  publishApps();
}
