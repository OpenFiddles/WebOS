import { useCallback, useEffect, useState } from "react";
import "./CloudComputeSettings.css";

type CloudBridge = { ready?: Promise<unknown>; getStatus?: () => { user?: { id?: string; is_anonymous?: boolean } }; getAccessToken?: () => Promise<string | null> };
type Entitlement = { tier: "owner_free" | "pro" | "ultimate" | "free"; status: string; expiresAt: string | null; entitled: boolean };
type ComputeStatus = { ok: boolean; signedIn: boolean; entitlement: Entitlement; provider: { configured: boolean; name: string | null }; resources: { instances: number; running: number }; limits: { instanceCap: number | null; usageBillingEnabled: boolean } };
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
const tierName = (tier: Entitlement["tier"]) => ({ owner_free: "Owner access", pro: "Pro", ultimate: "Ultimate", free: "Free" })[tier];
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
      if (result.entitlement.entitled && result.provider.configured) {
        const inventory = await loadInstances(token);
        setInstances(inventory.instances);
        setData(current => current ? { ...current, resources: inventory.totals } : current);
        setMessage("Connected to Google Compute Engine.");
      } else {
        setInstances([]);
        setMessage(result.entitlement.entitled ? "Google Cloud credentials are not configured." : "Cloud Compute requires an eligible plan.");
      }
    } catch (error) {
      setInstances([]);
      setMessage(error instanceof Error ? error.message : "Cloud Compute status is unavailable.");
    } finally { setBusy(false); }
  }, []);
  useEffect(() => { let active = true; const start = async () => { const api = bridge(); try { if (api?.ready) await api.ready; } catch {} if (active) await refresh(); }; void start(); const sync = () => void refresh(); window.addEventListener("webos:cloud-state", sync); return () => { active = false; window.removeEventListener("webos:cloud-state", sync); }; }, [refresh]);
  const tier = data?.entitlement.tier || "free";
  return <div className="ccs-root">
    <section className="ccs-card ccs-overview">
      <div className="ccs-overview-copy"><span className="ccs-eyebrow">SPARKOS HOSTED COMPUTE</span><h2>Cloud Compute Manager</h2></div>
      <span className={"ccs-access "+(data?.entitlement.entitled ? "is-enabled" : "")}>{busy ? "Checking…" : data?.entitlement.entitled ? "Access enabled" : "Plan required"}</span>
    </section>
    <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">ACCOUNT ENTITLEMENT</span><h3>Access & permissions</h3></div><button className="ccs-refresh" onClick={() => void refresh()} disabled={busy}>↻ Refresh</button></div>
      <div className="ccs-facts">
        <div><span>Plan / grant</span><strong>{busy ? "Checking…" : tierName(tier)}</strong></div>
        <div><span>Entitlement status</span><strong>{data?.entitlement.status || "Unavailable"}</strong></div>
        <div><span>Cloud compute permission</span><strong>{data ? data.entitlement.entitled ? "Granted" : "Not granted" : "Not checked"}</strong></div>
        <div><span>Connection</span><strong>{data?.provider.configured ? data.provider.name || "Configured" : "Not configured"}</strong></div>
      </div>
    </section>
    <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">RESOURCE INVENTORY</span><h3>Google Compute Engine</h3></div><span className="ccs-count">{data?.resources.instances ?? "—"} instances</span></div>
      <div className="ccs-metrics"><div><strong>{data?.resources.running ?? "—"}</strong><span>Running</span></div><div><strong>{data?.resources.instances ?? "—"}</strong><span>Total</span></div><div><strong>{data?.limits.instanceCap ?? "—"}</strong><span>Instance cap</span></div></div>
      {instances.length ? <div className="ccs-instance-list">{instances.map(instance => <div className="ccs-instance" key={instance.id || instance.name}><div><strong>{instance.name}</strong><span>{instance.zone} · {instance.machineType}</span></div><span className={"ccs-instance-state "+(instance.status === "RUNNING" ? "is-running" : "")}>{instance.status}</span></div>)}</div> : <div className="ccs-empty"><span className="ccs-empty-icon">◇</span><div><strong>{data?.provider.configured ? "No instances found" : "Compute provider not connected"}</strong></div></div>}
    </section>
    <p className="ccs-message" role="status" aria-live="polite">{message}</p>
  </div>;
}
