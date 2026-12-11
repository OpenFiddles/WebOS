import { useCallback, useEffect, useState } from "react";
import "./CloudComputeSettings.css";
type CloudBridge = { ready?: Promise<unknown>; getStatus?: () => { user?: { id?: string; is_anonymous?: boolean } }; getAccessToken?: () => Promise<string | null> };
type Tier = "owner_free" | "pro" | "ultimate" | "free";
type Entitlement = { tier: Tier; status: string; expiresAt: string | null; entitled: boolean };
type ComputeStatus = {
  ok: boolean; signedIn: boolean; entitlement: Entitlement;
  provider: { configured: boolean; name: string | null; kind: "google_compute" | null };
  providers: { vercelSandbox: { configured: boolean; plan: string; monthlyActiveCpuSeconds: number; monthlyPoolBudgetSeconds: number; free: boolean; internalOnly: boolean; customerEligible: boolean }; googleCompute: { configured: boolean; name: string } };
  globalControl: { enabled: boolean; reason: string | null; updatedAt: string | null };
  pricing: { ultimateMonthlyUsd: number; ultimateHourlyUsdPerVm: number; ultimateMonthlyIncludesAllSlots: boolean; ultimateConcurrentSlots: number; ultimateUnlimitedSlots: number; ultimate48HourSlots: number; ultimate48HourRunSeconds: number };
  resources: { instances: number; running: number };
  limits: { runtimeSeconds: number | null; startupCap: number | null; concurrentCap: number | null; usageBillingEnabled: boolean };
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
  const minutes = Math.floor(Math.max(0, seconds) / 60), hours = Math.floor(minutes / 60);
  return hours ? hours + "h " + (minutes % 60) + "m" : minutes + "m";
};
const percent = (used: number, cap: number | null) => cap == null ? 0 : Math.min(100, Math.max(0, used / Math.max(1, cap) * 100));

function VercelProviderNotice({ isOwner }: { isOwner: boolean }) {
  return <section className="ccs-card ccs-vercel-free">
    <div className="ccs-section-title"><div><span className="ccs-eyebrow">{isOwner ? "INTERNAL DEVELOPMENT" : "FREE COMPUTE"}</span><h3>{isOwner ? "Vercel Sandbox" : "Free compute provider"}</h3></div><span className="ccs-access">Unavailable</span></div>
    <p>{isOwner
      ? "Vercel Sandbox is not enabled. The current Hobby plan is non-commercial, and Vercel restricts using its services as third-party compute. It cannot power SparkOS customer workloads."
      : "The Free allocation is defined, but no customer-eligible compute provider is connected yet. No VM will be started or billed."}</p>
  </section>;
}

export function CloudComputeSettings() {
  const [data, setData] = useState<ComputeStatus | null>(null);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [busy, setBusy] = useState(true);
  const [controlBusy, setControlBusy] = useState(false);
  const [message, setMessage] = useState("Checking your SparkOS account…");
  const [controlMessage, setControlMessage] = useState("");
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const token = await accessToken(), result = await loadStatus(token);
      setData(result);
      if (result.provider.kind === "google_compute" && result.provider.configured) {
        const inventory = await loadInstances(token);
        setInstances(inventory.instances);
        setMessage("Connected to Google Compute Engine.");
      } else {
        setInstances([]);
        setMessage("No customer-eligible free compute provider is connected yet.");
      }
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

  const toggleGlobal = async () => {
    if (!data || controlBusy) return;
    const enabled = !data.globalControl.enabled;
    const prompt = enabled ? "Re-enable SparkOS Cloud Compute for all accounts?" : "Disable Cloud Compute globally and request shutdown of all SparkOS-managed running VMs?";
    if (!window.confirm(prompt)) return;
    setControlBusy(true); setControlMessage("");
    try {
      const token = await accessToken();
      const response = await fetch("/api/cloud-compute/control", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, reason: enabled ? "Cloud Compute available" : "Disabled by owner" }), cache: "no-store"
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Could not update global compute control.");
      setControlMessage(enabled ? "Cloud Compute has been re-enabled." :
        "Global shutdown requested: " + (result.shutdown?.stopRequestsSubmitted ?? 0) + " stop requests submitted. " +
        (result.shutdown?.failures?.length ? result.shutdown.failures.length + " could not be stopped; check Google Cloud permissions." : ""));
      await refresh();
    } catch (error) { setControlMessage(error instanceof Error ? error.message : "Global control update failed."); }
    finally { setControlBusy(false); }
  };

  const tier = data?.entitlement.tier || "free";
  const runtimeCap = data?.limits.runtimeSeconds ?? null, startupCap = data?.limits.startupCap ?? null;
  const runtimeUsed = data?.usage.runtimeSeconds ?? 0, startsUsed = data?.usage.startupCount ?? 0;
  const isOwner = tier === "owner_free";
  const runtimeRemaining = runtimeCap == null ? null : Math.max(0, runtimeCap - runtimeUsed);
  const startsRemaining = startupCap == null ? null : Math.max(0, startupCap - startsUsed);
  const concurrentCap = data?.limits.concurrentCap ?? null;
  const period = data?.usage.periodStart ? new Date(data.usage.periodStart).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }) : "This month";
  const globalEnabled = data?.globalControl.enabled !== false;

  return <div className="ccs-root">
    <section className="ccs-card ccs-overview">
      <div className="ccs-overview-copy"><span className="ccs-eyebrow">SPARKOS HOSTED COMPUTE</span><h2>Cloud Compute Manager</h2></div>
      <span className={"ccs-access " + (data?.entitlement.entitled && globalEnabled ? "is-enabled" : "")}>{busy ? "Checking…" : globalEnabled ? "Access enabled" : "Globally disabled"}</span>
    </section>
    {(tier === "free" || isOwner) && <VercelProviderNotice isOwner={isOwner} />}
    {isOwner && <section className="ccs-card ccs-owner-control">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">OWNER CONTROL</span><h3>Global Cloud Compute</h3></div><span className={"ccs-access " + (globalEnabled ? "is-enabled" : "")}>{globalEnabled ? "Enabled" : "Disabled"}</span></div>
      <p>Disabling blocks SparkOS compute and requests shutdown of all SparkOS-managed running VMs.</p>
      <button className={globalEnabled ? "ccs-danger-button" : "ccs-enable-button"} onClick={() => void toggleGlobal()} disabled={controlBusy || busy}>
        {controlBusy ? "Applying…" : globalEnabled ? "Disable all Cloud Compute" : "Re-enable Cloud Compute"}
      </button>
      {controlMessage && <p className="ccs-control-message" role="status">{controlMessage}</p>}
      {data?.globalControl.reason && <small>{data.globalControl.reason}</small>}
    </section>}
    {!globalEnabled && <section className="ccs-card ccs-disabled-banner" role="status"><strong>Cloud Compute is disabled globally.</strong><span>New compute usage is blocked. Any failed stop requests need Google Cloud permission review.</span></section>}
    <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">MONTHLY USAGE</span><h3>{period}</h3></div><button className="ccs-refresh" onClick={() => void refresh()} disabled={busy}>↻ Refresh</button></div>
      <div className="ccs-usage-grid">
        <div className="ccs-usage-item"><div className="ccs-usage-heading"><span>Compute runtime</span><strong>{runtimeCap == null ? "Unlimited" : duration(runtimeUsed) + " / " + duration(runtimeCap)}</strong></div>
          {runtimeCap != null && <div className="ccs-meter"><span style={{ width: percent(runtimeUsed, runtimeCap) + "%" }} /></div>}
          <small>{runtimeCap == null ? "No monthly runtime limit" : duration(runtimeRemaining || 0) + " remaining"}</small></div>
        <div className="ccs-usage-item"><div className="ccs-usage-heading"><span>VM startups</span><strong>{startupCap == null ? "Unlimited" : startsUsed + " / " + startupCap}</strong></div>
          {startupCap != null && <div className="ccs-meter"><span style={{ width: percent(startsUsed, startupCap) + "%" }} /></div>}
          <small>{startupCap == null ? "No monthly startup limit" : startsRemaining + " starts remaining"}</small></div>
        <div className="ccs-usage-item"><div className="ccs-usage-heading"><span>Running VMs</span><strong>{data?.usage.activeSessions ?? 0} / {concurrentCap == null ? "∞" : concurrentCap}</strong></div>
          {concurrentCap != null && <div className="ccs-meter"><span style={{ width: percent(data?.usage.activeSessions ?? 0, concurrentCap) + "%" }} /></div>}
          <small>{concurrentCap == null ? "No account concurrency cap" : concurrentCap + " running VM" + (concurrentCap === 1 ? "" : "s") + " maximum"}</small></div>
      </div>
      <p className="ccs-usage-note">Free: 20 minutes and 2 starts per month once a customer-eligible provider is connected. Pro: 20 hours per month. Ultimate: 5 simultaneous VMs—2 unlimited and 3 limited to 48 hours per run. Owner access is unlimited. Usage resets monthly.</p>
    </section>
    <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">ULTIMATE PRICING</span><h3>Choose how to pay</h3></div></div>
      <div className="ccs-pricing-grid">
        <div className="ccs-price-option"><span>Monthly</span><strong>$120<small>/month</small></strong><p>All 5 VM slots included. 2 unlimited; 3 up to 48 hours per run.</p></div>
        <div className="ccs-price-option"><span>Flexible</span><strong>$2<small>/VM-hour</small></strong><p>Pay for each running VM. 1 VM: $2/hour · 5 VMs: $10/hour.</p></div>
      </div>
      <p className="ccs-usage-note">Billing selection and checkout are not active yet. No charges are being made. Monthly Ultimate includes all five slots.</p>
    </section>
    <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">ACCOUNT ENTITLEMENT</span><h3>Access & permissions</h3></div></div>
      <div className="ccs-facts">
        <div><span>Plan / grant</span><strong>{busy ? "Checking…" : tierName(tier)}</strong></div>
        <div><span>Entitlement status</span><strong>{data?.entitlement.status || "Unavailable"}</strong></div>
        <div><span>Cloud compute permission</span><strong>{data ? (globalEnabled ? "Granted" : "Globally blocked") : "Not checked"}</strong></div>
        <div><span>Connection</span><strong>{data?.provider.configured ? data.provider.name || "Configured" : "Not configured"}</strong></div>
      </div>
    </section>
    {data?.provider.kind === "google_compute" && <section className="ccs-card">
      <div className="ccs-section-title"><div><span className="ccs-eyebrow">RESOURCE INVENTORY</span><h3>Google Compute Engine</h3></div><span className="ccs-count">{instances.length} instances</span></div>
      <div className="ccs-metrics"><div><strong>{instances.filter(item => item.status === "RUNNING").length}</strong><span>Running</span></div><div><strong>{instances.length}</strong><span>Total</span></div><div><strong>{concurrentCap == null ? "∞" : concurrentCap}</strong><span>Concurrent cap</span></div></div>
      {instances.length ? <div className="ccs-instance-list">{instances.map(instance => <div className="ccs-instance" key={instance.id || instance.name}><div><strong>{instance.name}</strong><span>{instance.zone} · {instance.machineType}</span></div><span className={"ccs-instance-state " + (instance.status === "RUNNING" ? "is-running" : "")}>{instance.status}</span></div>)}</div> : <div className="ccs-empty"><span className="ccs-empty-icon">◇</span><div><strong>No SparkOS-managed instances found</strong></div></div>}
    </section>}
    <p className="ccs-message" role="status" aria-live="polite">{message} VM provisioning and customer billing remain inactive until those workflows are implemented.</p>
  </div>;
}