import { useCallback, useEffect, useState } from "react";
import "./CloudComputeSettings.css";

type CloudBridge = { ready?: Promise<unknown>; getStatus?: () => { user?: { id?: string; is_anonymous?: boolean } }; getAccessToken?: () => Promise<string | null> };
type Entitlement = { tier: "owner_free" | "pro" | "ultimate" | "free"; status: string; expiresAt: string | null; entitled: boolean };
type ComputeStatus = { ok: boolean; signedIn: boolean; entitlement: Entitlement; provider: { configured: boolean; name: string | null }; resources: { instances: number; running: number }; limits: { instanceCap: number | null; usageBillingEnabled: boolean } };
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
async function loadStatus(): Promise<ComputeStatus> {
  const token = await accessToken();
  const response = await fetch("/api/cloud-compute/status", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Could not load cloud compute access.");
  return data as ComputeStatus;
}
const tierName = (tier: Entitlement["tier"]) => ({ owner_free: "Owner access", pro: "Pro", ultimate: "Ultimate", free: "Free" })[tier];
export function CloudComputeSettings() {
  const [data, setData] = useState<ComputeStatus | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("Checking your SparkOS account…");
  const refresh = useCallback(async () => {
    setBusy(true);
    try { const result = await loadStatus(); setData(result); setMessage(result.entitlement.entitled ? "Your account is authorized for Cloud Compute." : "Cloud Compute requires an eligible plan."); }
    catch (error) { setData(null); setMessage(error instanceof Error ? error.message : "Cloud Compute status is unavailable."); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { let active = true; const start = async () => { const api = bridge(); try { if (api?.ready) await api.ready; } catch {} if (active) await refresh(); }; void start(); const sync = () => void refresh(); window.addEventListener("webos:cloud-state", sync); return () => { active = false; window.removeEventListener("webos:cloud-state", sync); }; }, [refresh]);
  const tier = data?.entitlement.tier || "free";
  return <div className="ccs-root">
    <section className="ccs-card ccs-overview">
      <div className="ccs-overview-copy"><span className="ccs-eyebrow">SPARKOS HOSTED COMPUTE</span><h2>Cloud Compute Manager</h2><p>Manage hosted environments from SparkOS. Your account access is checked by the server, not by this screen.</p></div>
      <span className={"ccs-access "+(data?.entitlement.entitled ? "is-enabled" : "")}>{busy ? "Checking…" : data?.entitlement.entitled ? "Access enabled" : "Plan required"}</span>
    </section>
    <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">ACCOUNT ENTITLEMENT</span><h3>Access & permissions</h3></div><button className="ccs-refresh" onClick={() => void refresh()} disabled={busy}>↻ Refresh</button></div>
      <div className="ccs-facts">
        <div><span>Plan / grant</span><strong>{busy ? "Checking…" : tierName(tier)}</strong></div>
        <div><span>Entitlement status</span><strong>{data?.entitlement.status || "Unavailable"}</strong></div>
        <div><span>Cloud compute permission</span><strong>{data ? data.entitlement.entitled ? "Granted" : "Not granted" : "Not checked"}</strong></div>
        <div><span>Connection</span><strong>{data?.provider.configured ? data.provider.name || "Connected" : "Provider not configured"}</strong></div>
      </div>
    </section>
    <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">RESOURCE OVERVIEW</span><h3>Instances</h3></div><span className="ccs-count">{data?.resources.instances ?? "—"} total</span></div>
      <div className="ccs-metrics"><div><strong>{data?.resources.running ?? "—"}</strong><span>Running</span></div><div><strong>{data?.resources.instances ?? "—"}</strong><span>Saved instances</span></div><div><strong>{data?.limits.instanceCap ?? "—"}</strong><span>Instance cap</span></div></div>
      <div className="ccs-empty"><span className="ccs-empty-icon">◇</span><div><strong>{data?.provider.configured ? "No hosted instances yet" : "Compute provider not connected"}</strong><p>{data?.provider.configured ? "Your hosted instances will appear here when the provider integration is enabled." : "Your account entitlement is separate from provider connectivity. No virtual machines or billable resources can be created yet."}</p></div></div>
    </section>
    <section className="ccs-card ccs-safety">
      <span className="ccs-eyebrow">COST & SAFETY CONTROLS</span>
      <h3>Protected by default</h3>
      <ul><li>Every operation must be authorized on the server.</li><li>Plan access does not mean unlimited compute or storage.</li><li>Resource creation stays disabled until a provider, quotas, and cost controls are configured.</li><li>No provider credentials or secret keys are stored in browser settings.</li></ul>
    </section>
    <p className="ccs-message" role="status" aria-live="polite">{message}</p>
  </div>;
}
