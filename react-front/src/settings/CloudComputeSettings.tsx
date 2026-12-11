import { useCallback, useEffect, useState } from "react";
import "./CloudComputeSettings.css";
type CloudBridge = { ready?: Promise<unknown>; getStatus?: () => { user?: { id?: string; is_anonymous?: boolean } }; getAccessToken?: () => Promise<string | null> };
type Tier = "owner_free" | "pro" | "ultimate" | "free";
type Entitlement = { tier: Tier; status: string; expiresAt: string | null; entitled: boolean };
type ComputeStatus = {
  ok: boolean; signedIn: boolean; entitlement: Entitlement;
  provider: { configured: boolean; name: string | null };
  resources: { instances: number; running: number };
  limits: { runtimeSeconds: number | null; startupCap: number | null; concurrentCap: number; usageBillingEnabled: boolean };
  usage: { periodStart: string; runtimeSeconds: number; startupCount: number; activeSessions: number };
};
type Instance = { id: string; name: string; zone: string; machineType: string; status: string; createdAt: string | null };
const bridge = () => (window as unknown as { WebOSCloud?: CloudBridge }).WebOSCloud;
async function accessToken() {
  const api = bridge();
  if (api?.ready) await api.ready;
  const user = api?.getStatus?.().user;
  if (!user || user.is_anonymous) throw new Error("Sign in to a registered SparkOS account to view cloud compute access.");
  const token = await api?.getAccessToken?.();
  if (!token) throw new Error("Your SparkOS session expired. Sign in again.");
  return token;
}
async function loadStatus(token: string): Promise<ComputeStatus> {
  const response = await fetch("/api/cloud-compute/status", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Could not load cloud compute access.");
  return data as ComputeStatus;
}
async function loadInstances(token: string) {
  const response = await fetch("/api/cloud-compute/instances", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Could not connect to Google Compute Engine.");
  return data as { instances: Instance[]; totals: { instances: number; running: number } };
}
const tierName = (tier: Tier) => ({ owner_free: "Owner access", pro: "Pro", ultimate: "Ultimate", free: "Free" })[tier];
const duration = (seconds: number) => {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? hours + "h " + (minutes % 60) + "m" : minutes + "m";
};
const percent = (used: number, cap: number | null) => cap == null ? 0 : Math.min(100, Math.max(0, used / Math.max(1, cap) * 100));
export function CloudComputeSettings() {
  const [data, setData] = useState<ComputeStatus | null>(null);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("Checking your SparkOS account…");
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const token = await accessToken();
      const result = await loadStatus(token);
      setData(result);
      if (result.provider.configured) {
        const inventory = await loadInstances(token);
        setInstances(inventory.instances);
        setMessage("Connected to Google Compute Engine.");
      } else { setInstances([]); setMessage("Google Cloud credentials are not configured."); }
    } catch (error) {
      setInstances([]);
      setMessage(error instanceof Error ? error.message : "Cloud Compute status is unavailable.");
    } finally { setBusy(false); }
  }, []);
  useEffect(() => {
    let active = true;
    const start = async () => { const api = bridge(); try { if (api?.ready) await api.ready; } catch {} if (active) await refresh(); };
    void start();
    const sync = () => void refresh();
    window.addEventListener("webos:cloud-state", sync);
    return () => { active = false; window.removeEventListener("webos:cloud-state", sync); };
  }, [refresh]);
  const tier = data?.entitlement.tier || "free";
  const runtimeCap = data?.limits.runtimeSeconds ?? null;
  const startupCap = data?.limits.startupCap ?? null;
  const runtimeUsed = data?.usage.runtimeSeconds ?? 0;
  const startsUsed = data?.usage.startupCount ?? 0;
  const isOwner = tier === "owner_free";
  const runtimeRemaining = runtimeCap == null ? null : Math.max(0, runtimeCap - runtimeUsed);
  const startsRemaining = startupCap == null ? null : Math.max(0, startupCap - startsUsed);
  const period = data?.usage.periodStart ? new Date(data.usage.periodStart).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }) : "This month";
  return <div className="ccs-root">
    <section className="ccs-card ccs-overview">
      <div className="ccs-overview-copy"><span className="ccs-eyebrow">SPARKOS HOSTED COMPUTE</span><h2>Cloud Compute Manager</h2></div>
      <span className={"ccs-access " + (data?.entitlement.entitled ? "is-enabled" : "")}>{busy ? "Checking…" : "Access enabled"}</span>
    </section>
    <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">MONTHLY USAGE</span><h3>{period}</h3></div><button className="ccs-refresh" onClick={() => void refresh()} disabled={busy}>↻ Refresh</button></div>
      <div className="ccs-usage-grid">
        <div className="ccs-usage-item">
          <div className="ccs-usage-heading"><span>Compute runtime</span><strong>{isOwner ? "Unlimited" : duration(runtimeUsed) + " / " + duration(runtimeCap || 0)}</strong></div>
          {!isOwner && <div className="ccs-meter"><span style={{ width: percent(runtimeUsed, runtimeCap) + "%" }} /></div>}
          <small>{isOwner ? "No monthly runtime limit" : duration(runtimeRemaining || 0) + " remaining"}</small>
        </div>
        <div className="ccs-usage-item">
          <div className="ccs-usage-heading"><span>VM startups</span><strong>{startupCap == null ? "Unlimited" : startsUsed + " / " + startupCap}</strong></div>
          {startupCap != null && <div className="ccs-meter"><span style={{ width: percent(startsUsed, startupCap) + "%" }} /></div>}
          <small>{startupCap == null ? "No monthly startup limit" : startsRemaining + " starts remaining"}</small>
        </div>
        <div className="ccs-usage-item">
          <div className="ccs-usage-heading"><span>Running VMs</span><strong>{data?.usage.activeSessions ?? 0} / 1</strong></div>
          <div className="ccs-meter"><span style={{ width: percent(data?.usage.activeSessions ?? 0, 1) + "%" }} /></div>
          <small>One running VM per account</small>
        </div>
      </div>
      <p className="ccs-usage-note">Free: 20 minutes and 2 VM startups each month. Pro and Ultimate: 20 hours each month. Your owner account has unlimited runtime and startups. Monthly usage resets on the 1st.</p>
    </section>
    <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">ACCOUNT ENTITLEMENT</span><h3>Access & permissions</h3></div></div>
      <div className="ccs-facts">
        <div><span>Plan / grant</span><strong>{busy ? "Checking…" : tierName(tier)}</strong></div>
        <div><span>Entitlement status</span><strong>{data?.entitlement.status || "Unavailable"}</strong></div>
        <div><span>Cloud compute permission</span><strong>{data ? "Granted" : "Not checked"}</strong></div>
        <div><span>Connection</span><strong>{data?.provider.configured ? data.provider.name || "Configured" : "Not configured"}</strong></div>
      </div>
    </section>
    <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">RESOURCE INVENTORY</span><h3>Google Compute Engine</h3></div><span className="ccs-count">{instances.length} instances</span></div>
      <div className="ccs-metrics"><div><strong>{instances.filter(item => item.status === "RUNNING").length}</strong><span>Running</span></div><div><strong>{instances.length}</strong><span>Total</span></div><div><strong>1</strong><span>Concurrent cap</span></div></div>
      {instances.length ? <div className="ccs-instance-list">{instances.map(instance => <div className="ccs-instance" key={instance.id || instance.name}><div><strong>{instance.name}</strong><span>{instance.zone} · {instance.machineType}</span></div><span className={"ccs-instance-state " + (instance.status === "RUNNING" ? "is-running" : "")}>{instance.status}</span></div>)}</div> : <div className="ccs-empty"><span className="ccs-empty-icon">◇</span><div><strong>No SparkOS-managed instances found</strong></div></div>}
    </section>
    <p className="ccs-message" role="status" aria-live="polite">{message} Usage metering is prepared; VM start/stop controls remain disabled until write permissions and billing safeguards are configured.</p>
  </div>;
}
