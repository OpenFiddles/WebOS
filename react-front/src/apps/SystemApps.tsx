import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import * as FS from "../files/FilesystemService";
import "./SystemApps.css";

type WindowInfo = { id: string; title: string; appId: string; minimized: boolean; active: boolean; workspace: string; memory?: number };
declare global {
  interface Window {
    WebOSAppRegistry?: { all: () => Array<{ id: string; name?: string; icon?: string }> };
    WebOSWorkspaces?: { list?: () => Array<{ id: string; name: string }>; activeId?: () => string; switchTo?: (id: string) => void };
    WebOS?: { system?: { getInfo?: () => Record<string, unknown> }; hardware?: { capabilities?: () => Record<string, boolean>; gpuInfo?: () => Promise<unknown> }; processes?: { list?: () => Array<Record<string, unknown>> } };
    WebOSNotifications?: { notify?: (title: string, message: string, options?: Record<string, unknown>) => Promise<boolean> };
    focusWindow?: (win: HTMLElement) => void;
  }
}
const readWindowInfo = (): WindowInfo[] => [...document.querySelectorAll<HTMLElement>("#window-workspace > .window-shell")]
  .filter(win => !win.classList.contains("is-closing"))
  .map(win => ({ id: win.id, title: win.querySelector(".window-title-text")?.textContent?.trim() || "Application", appId: win.dataset.webosAppId || "unknown", minimized: win.classList.contains("is-minimized"), active: !win.classList.contains("is-minimized") && win.getAttribute("aria-hidden") !== "true", workspace: win.dataset.workspaceId || "workspace-1" }));

function useWindows() {
  const [windows, setWindows] = useState<WindowInfo[]>(readWindowInfo);
  useEffect(() => {
    const refresh = () => setWindows(readWindowInfo());
    const root = document.getElementById("window-workspace");
    const observer = root ? new MutationObserver(refresh) : null;
    observer?.observe(root!, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "aria-hidden"] });
    window.addEventListener("webos:windows-changed", refresh);
    return () => { observer?.disconnect(); window.removeEventListener("webos:windows-changed", refresh); };
  }, []);
  return windows;
}
const formatBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes < 0) return "Unknown";
  if (bytes < 1024) return bytes + " B";
  const units = ["KB", "MB", "GB", "TB"]; let value = bytes / 1024, index = 0;
  while (value >= 1024 && index < units.length - 1) { value /= 1024; index++; }
  return value.toFixed(value >= 10 ? 1 : 2) + " " + units[index];
};
function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return <section className="webos-system-panel"><header><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div></header>{children}</section>;
}
function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <div className="webos-system-metric"><small>{label}</small><strong>{value}</strong>{detail && <span>{detail}</span>}</div>;
}

export function TaskManagerApp() {
  const windows = useWindows();
  const processes = window.WebOS?.processes?.list?.() || [];
  const activate = (entry: WindowInfo) => {
    const win = document.getElementById(entry.id); if (!win) return;
    if (win.hidden) { const ws = window.WebOSWorkspaces; if (ws?.switchTo) ws.switchTo(entry.workspace); }
    win.hidden = false; win.inert = false; win.classList.remove("is-minimized"); win.removeAttribute("aria-hidden");
    window.focusWindow?.(win); window.dispatchEvent(new CustomEvent("webos:windows-changed"));
  };
  const close = (entry: WindowInfo) => document.getElementById(entry.id)?.querySelector<HTMLButtonElement>(".win-btn.close")?.click();
  return <div className="webos-system-app">
    <div className="webos-system-summary"><Metric label="Open windows" value={String(windows.length)}/><Metric label="Background processes" value={String(processes.length)}/><Metric label="Workspaces" value={String(window.WebOSWorkspaces?.list?.().length || 1)}/></div>
    <Panel title="Running applications" subtitle="Manage windows in your current WebOS session.">
      {windows.length ? <div className="webos-system-table">{windows.map(item => <div className="webos-system-row" key={item.id}><div><strong>{item.title}</strong><small>{item.appId} · {item.workspace}</small></div><span className={"webos-system-state " + (item.minimized ? "muted" : "active")}>{item.minimized ? "Minimized" : "Running"}</span><button type="button" onClick={() => activate(item)}>{item.minimized ? "Restore" : "Focus"}</button><button type="button" className="danger" onClick={() => close(item)}>Close</button></div>)}</div> : <p className="webos-system-empty">No application windows are open.</p>}
    </Panel>
    <Panel title="Registered processes" subtitle="Processes registered through the WebOS app API.">
      {processes.length ? processes.map((item, index) => <div className="webos-system-row" key={String(item.id || index)}><div><strong>{String(item.name || item.id || "Process")}</strong><small>{String(item.detail || item.state || "Registered process")}</small></div><span className="webos-system-state active">Tracked</span></div>) : <p className="webos-system-empty">No app processes have registered yet.</p>}
    </Panel>
  </div>;
}

export function SystemMonitorApp() {
  const [tick, setTick] = useState(0);
  const windows = useWindows();
  useEffect(() => { const timer = window.setInterval(() => setTick(value => value + 1), 2500); return () => window.clearInterval(timer); }, []);
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  const connection = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean } }).connection;
  const info = window.WebOS?.system?.getInfo?.() || {};
  const online = navigator.onLine;
  return <div className="webos-system-app">
    <div className="webos-system-summary">
      <Metric label="Session" value={online ? "Online" : "Offline"} detail={"Refresh " + tick}/>
      <Metric label="Open windows" value={String(windows.length)}/>
      <Metric label="JS heap" value={memory ? formatBytes(memory.usedJSHeapSize) : "Not exposed"} detail={memory ? "of " + formatBytes(memory.jsHeapSizeLimit) : "Browser privacy / support dependent"}/>
      <Metric label="Network" value={connection?.effectiveType || "Unknown"} detail={connection?.rtt ? connection.rtt + " ms RTT" : "Connection details unavailable"}/>
    </div>
    <Panel title="System" subtitle="Runtime and browser-provided environment details.">
      <div className="webos-system-kv">{Object.entries(info).filter(([, value]) => ["string","number","boolean"].includes(typeof value)).map(([key, value]) => <div key={key}><span>{key.replace(/[A-Z]/g, letter => " " + letter).replace(/^./, letter => letter.toUpperCase())}</span><strong>{String(value)}</strong></div>)}</div>
    </Panel>
    <Panel title="Live session" subtitle="This is browser-visible telemetry, not kernel-level hardware monitoring.">
      <div className="webos-system-kv"><div><span>Document visibility</span><strong>{document.visibilityState}</strong></div><div><span>Online state</span><strong>{online ? "Connected" : "Offline"}</strong></div><div><span>Network downlink</span><strong>{connection?.downlink ? connection.downlink + " Mbps" : "Not exposed"}</strong></div><div><span>Data saver</span><strong>{connection?.saveData ? "Enabled" : "Off / unknown"}</strong></div><div><span>Device memory hint</span><strong>{(navigator as Navigator & { deviceMemory?: number }).deviceMemory ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory + " GB" : "Not exposed"}</strong></div><div><span>Hardware concurrency</span><strong>{navigator.hardwareConcurrency || "Not exposed"} logical cores</strong></div></div>
    </Panel>
  </div>;
}

export function HardwareManagerApp() {
  const [capabilities, setCapabilities] = useState<Record<string, boolean>>(() => window.WebOS?.hardware?.capabilities?.() || {});
  const [gpu, setGpu] = useState("Not queried");
  const [busy, setBusy] = useState(false);
  const refresh = () => setCapabilities(window.WebOS?.hardware?.capabilities?.() || {});
  const inspectGpu = async () => { setBusy(true); try { const result = await window.WebOS?.hardware?.gpuInfo?.(); setGpu(result ? JSON.stringify(result) : "No GPU adapter exposed."); } catch (error) { setGpu(error instanceof Error ? error.message : String(error)); } finally { setBusy(false); } };
  return <div className="webos-system-app">
    <Panel title="Browser hardware capabilities" subtitle="Availability is reported by this browser and may depend on permissions, secure context, and device support.">
      <div className="webos-capability-grid">{Object.entries(capabilities).map(([name, available]) => <div className="webos-capability" key={name}><span className={available ? "available" : ""}/><div><strong>{name.replace(/([A-Z])/g, " $1")}</strong><small>{available ? "Available" : "Unavailable"}</small></div></div>)}</div>
      <button type="button" onClick={refresh}>Refresh capabilities</button>
    </Panel>
    <Panel title="Graphics adapter" subtitle="GPU inspection is requested only after you press the button.">
      <button type="button" disabled={busy} onClick={() => void inspectGpu()}>{busy ? "Inspecting…" : "Inspect WebGPU adapter"}</button><pre className="webos-system-pre">{gpu}</pre>
    </Panel>
    <p className="webos-system-note">WebOS cannot read unrestricted hardware sensors or device internals from a normal browser tab. Device access APIs require explicit user gestures and browser permission prompts.</p>
  </div>;
}

export function StorageManagerApp() {
  const [usage, setUsage] = useState<{ files: number; folders: number; bytes: number } | null>(null);
  const [estimate, setEstimate] = useState<{ usage?: number; quota?: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    setBusy(true);
    try { const [local, browser] = await Promise.all([FS.usage(), navigator.storage?.estimate?.() || Promise.resolve(null)]); setUsage(local); setEstimate(browser); setPersisted(await navigator.storage?.persisted?.() ?? null); }
    catch (error) { void window.WebOSNotifications?.notify?.("Storage inspection failed", error instanceof Error ? error.message : String(error), { level: "warning", source: "Storage Manager" }); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const requestPersistence = async () => { const result = await navigator.storage?.persist?.(); setPersisted(!!result); };
  return <div className="webos-system-app">
    <div className="webos-system-summary"><Metric label="WebOS files" value={String(usage?.files ?? "—")}/><Metric label="Folders" value={String(usage?.folders ?? "—")}/><Metric label="Virtual filesystem" value={formatBytes(usage?.bytes ?? 0)}/><Metric label="Origin storage" value={estimate ? formatBytes(estimate.usage || 0) : "—"} detail={estimate?.quota ? "of " + formatBytes(estimate.quota) : "Quota not exposed"}/></div>
    <Panel title="WebOS filesystem" subtitle="Profile-scoped IndexedDB storage used by File Explorer.">
      <div className="webos-system-kv"><div><span>Files</span><strong>{usage?.files ?? "Loading…"}</strong></div><div><span>Directories</span><strong>{usage?.folders ?? "Loading…"}</strong></div><div><span>Stored content</span><strong>{formatBytes(usage?.bytes ?? 0)}</strong></div></div>
      <button type="button" disabled={busy} onClick={() => void refresh()}>{busy ? "Refreshing…" : "Refresh usage"}</button>
    </Panel>
    <Panel title="Browser origin storage" subtitle="Browser-managed estimate across this site's storage APIs.">
      <div className="webos-system-kv"><div><span>Usage</span><strong>{estimate ? formatBytes(estimate.usage || 0) : "Not available"}</strong></div><div><span>Quota</span><strong>{estimate?.quota ? formatBytes(estimate.quota) : "Not exposed"}</strong></div><div><span>Persistent storage</span><strong>{persisted === null ? "Unknown" : persisted ? "Granted" : "Not granted"}</strong></div></div>
      <button type="button" onClick={() => void requestPersistence()}>Request persistent storage</button>
    </Panel>
    <p className="webos-system-note">The browser controls eviction and quota. This panel does not delete browser-wide data or Linux filesystem contents.</p>
  </div>;
}

export function NetworkManagerApp() {
  const [online, setOnline] = useState(navigator.onLine);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState("Not tested");
  const [lastChecked, setLastChecked] = useState("");
  const connection = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean } }).connection;
  useEffect(() => { const up = () => setOnline(true), down = () => setOnline(false); window.addEventListener("online", up); window.addEventListener("offline", down); return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); }; }, []);
  const test = async () => {
    setChecking(true); setResult("Checking WebOS service endpoint…");
    const started = performance.now();
    try {
      const response = await fetch("/api/cloud/config", { cache: "no-store", signal: AbortSignal.timeout(6000) });
      setResult(response.ok ? "WebOS service reachable · " + Math.round(performance.now() - started) + " ms" : "WebOS endpoint responded with HTTP " + response.status);
    } catch (error) { setResult(error instanceof Error ? error.message : "Connection test failed."); }
    finally { setLastChecked(new Date().toLocaleTimeString()); setChecking(false); }
  };
  return <div className="webos-system-app">
    <div className="webos-system-summary"><Metric label="Connection" value={online ? "Online" : "Offline"}/><Metric label="Network type" value={connection?.effectiveType || "Unknown"}/><Metric label="Downlink" value={connection?.downlink ? connection.downlink + " Mbps" : "Not exposed"}/><Metric label="RTT estimate" value={connection?.rtt ? connection.rtt + " ms" : "Not exposed"}/></div>
    <Panel title="Connectivity test" subtitle="Checks a same-origin WebOS service endpoint; it does not scan the local network.">
      <button type="button" disabled={checking || !online} onClick={() => void test()}>{checking ? "Testing…" : "Test WebOS connection"}</button>
      <p className="webos-network-result" role="status">{result}</p>{lastChecked && <small className="webos-system-note">Last checked {lastChecked}</small>}
    </Panel>
    <Panel title="Network state"><div className="webos-system-kv"><div><span>Browser online flag</span><strong>{String(online)}</strong></div><div><span>Save-data preference</span><strong>{connection?.saveData ? "Enabled" : "Off / unknown"}</strong></div><div><span>Service endpoint</span><strong>/api/cloud/config</strong></div></div></Panel>
  </div>;
}

export function CalculatorApp() {
  const [expression, setExpression] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const keys = ["7","8","9","÷","4","5","6","×","1","2","3","−","0",".","(",")","+","%","⌫","C","^","="];
  const evaluate = () => {
    const source = expression.replace(/[×]/g, "*").replace(/[÷]/g, "/").replace(/[−]/g, "-");
    if (!source.trim() || source.length > 128 || !/^[0-9+*/().%\s^-]+$/.test(source)) { setError("Enter a valid arithmetic expression."); return; }
    try {
      const tokens = source.match(/(?:\d+(?:\.\d*)?|\.\d+)|[()+\-*/%^]/g) || [];
      if (tokens.join("") !== source.replace(/\s+/g, "")) throw new Error("Invalid expression.");
      let i = 0;
      const primary = (): number => { if (tokens[i] === "(") { i++; const v = add(); if (tokens[i++] !== ")") throw new Error("Missing closing parenthesis."); return v; } const t = tokens[i++]; if (!t || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(t)) throw new Error("Expected a number."); return Number(t); };
      const power = (): number => { const a = primary(); return tokens[i] === "^" ? (i++, Math.pow(a, unary())) : a; };
      const unary = (): number => tokens[i] === "-" ? (i++, -unary()) : tokens[i] === "+" ? (i++, unary()) : power();
      const mul = (): number => { let v = unary(); while (["*","/","%"].includes(tokens[i] || "")) { const op = tokens[i++], b = unary(); v = op === "*" ? v*b : op === "/" ? v/b : v%b; } return v; };
      const add = (): number => { let v = mul(); while (tokens[i] === "+" || tokens[i] === "-") { const op = tokens[i++], b = mul(); v = op === "+" ? v+b : v-b; } return v; };
      const value = add(); if (i !== tokens.length || !Number.isFinite(value)) throw new Error("Invalid or non-finite result.");
      setAnswer(String(Number(value.toPrecision(12)))); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Calculation failed."); }
  };
  const press = (key: string) => { if (key === "=") return evaluate(); if (key === "C") { setExpression(""); setAnswer(""); setError(""); return; } if (key === "⌫") { setExpression(value => value.slice(0, -1)); return; } setExpression(value => value + (({"×":"*","÷":"/","−":"-"} as Record<string,string>)[key] || key)); };
  return <div className="webos-calculator"><div className="webos-calculator-screen"><small>{answer ? "Result" : "Enter a calculation"}</small><input aria-label="Calculator expression" value={expression} onChange={event => setExpression(event.target.value)} onKeyDown={event => { if (event.key === "Enter") evaluate(); }} placeholder="0"/><output aria-live="polite">{error || answer}</output></div><div className="webos-calculator-keys">{keys.map(key => <button key={key} type="button" className={key === "=" ? "equals" : ["÷","×","−","+","%","^"].includes(key) ? "operator" : ""} onClick={() => press(key)}>{key}</button>)}</div></div>;
}

export function AboutWebOSApp() {
  const info = window.WebOS?.system?.getInfo?.() || {};
  const apps = window.WebOSAppRegistry?.all?.() || [];
  return <div className="webos-system-app">
    <div className="webos-about-hero"><span>◈</span><h2>WebOS</h2><p>A literal OS in the browser.</p><small>Built as a web-native desktop environment.</small></div>
    <Panel title="Platform information"><div className="webos-system-kv">{Object.entries(info).map(([key, value]) => <div key={key}><span>{key}</span><strong>{String(value)}</strong></div>)}</div></Panel>
    <Panel title="Installed applications"><div className="webos-system-summary"><Metric label="Registered apps" value={String(apps.length)}/><Metric label="Runtime" value="React + TypeScript"/></div></Panel>
    <p className="webos-system-note">WebOS uses browser APIs and a profile-scoped virtual filesystem. Hardware and operating-system access is limited by the browser security model.</p>
  </div>;
}
