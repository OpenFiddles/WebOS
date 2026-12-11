"use strict";
const { readUserFromRequest } = require("../../lib/plus");
const { isConfigured: isGoogleConfigured } = require("../../lib/google-compute");
const { isConfigured: isVercelConfigured } = require("../../lib/vercel-sandbox.cjs");
function config() {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, ""), key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  let parsed; try { parsed = new URL(url); } catch { parsed = null; }
  if (!parsed || parsed.protocol !== "https:" || !key) throw new Error("Cloud Compute storage is not configured.");
  return { url, key };
}
async function rpc(c, name, body) {
  const response = await fetch(c.url + "/rest/v1/rpc/" + name, { method: "POST", headers: { apikey: c.key, Authorization: "Bearer " + c.key, "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  if (!response.ok) throw new Error("Cloud Compute account data is unavailable.");
  return response.json();
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ ok: false, message: "Method not allowed." }); }
  const user = await readUserFromRequest(req);
  if (!user) return res.status(401).json({ ok: false, message: "Sign in to SparkOS first." });
  if (user.isAnonymous) return res.status(403).json({ ok: false, message: "A registered SparkOS account is required." });
  try {
    const c = config();
    const entitlements = await rpc(c, "sparkos_get_cloud_compute_entitlement", { p_user_id: user.id });
    const row = Array.isArray(entitlements) ? entitlements[0] : null;
    const expiry = row && row.expires_at ? Date.parse(row.expires_at) : null;
    const active = !!row && row.status === "active" && (!expiry || expiry > Date.now());
    const tier = active && ["owner_free", "pro", "ultimate"].includes(row.access_tier) ? row.access_tier : "free";
    const usageRows = await rpc(c, "sparkos_get_cloud_compute_usage", { p_user_id: user.id });
    const usageRow = Array.isArray(usageRows) ? usageRows[0] : null;
    if (!usageRow) throw new Error("Cloud Compute usage data is unavailable.");
    const controlRows = await rpc(c, "sparkos_get_cloud_compute_control", {});
    const controlRow = Array.isArray(controlRows) ? controlRows[0] : null;
    if (!controlRow) throw new Error("Cloud Compute control state is unavailable.");
    const owner = tier === "owner_free";
    const vercelConfigured = isVercelConfigured();
    const googleConfigured = isGoogleConfigured();
    const providerKind = tier === "free" ? null : "google_compute";
    const providerConfigured = providerKind === "google_compute" ? googleConfigured : false;
    const limits = {
      runtimeSeconds: owner ? null : tier === "free" ? 1200 : tier === "pro" ? 72000 : null,
      startupCap: owner || tier !== "free" ? null : 2,
      concurrentCap: owner ? null : tier === "ultimate" ? 5 : 1,
      usageBillingEnabled: false
    };
    return res.status(200).json({
      ok: true, signedIn: true,
      entitlement: { tier, status: active ? "active" : "free", expiresAt: row?.expires_at || null, entitled: true },
      provider: { configured: providerConfigured, name: providerKind ? "Google Compute Engine" : null, kind: providerKind },
      providers: {
        vercelSandbox: {
          configured: vercelConfigured,
          plan: "Hobby",
          monthlyActiveCpuSeconds: 18000,
          monthlyPoolBudgetSeconds: 14400,
          free: false,
          internalOnly: true,
          customerEligible: false
        },
        googleCompute: { configured: googleConfigured, name: "Google Compute Engine" }
      },
      globalControl: { enabled: controlRow.enabled === true, reason: controlRow.reason || null, updatedAt: controlRow.updated_at || null },
      pricing: { ultimateMonthlyUsd: 120, ultimateHourlyUsdPerVm: 2, ultimateMonthlyIncludesAllSlots: true, ultimateConcurrentSlots: 5, ultimateUnlimitedSlots: 2, ultimate48HourSlots: 3, ultimate48HourRunSeconds: 172800 },
      resources: { instances: 0, running: Number(usageRow.active_sessions || 0) },
      limits,
      usage: { periodStart: usageRow.period_start, runtimeSeconds: Number(usageRow.runtime_seconds || 0), startupCount: Number(usageRow.startup_count || 0), activeSessions: Number(usageRow.active_sessions || 0) }
    });
  } catch (error) {
    console.error("[SparkOS Cloud Compute] Status lookup failed:", error && error.message);
    return res.status(503).json({ ok: false, message: "Cloud Compute status is temporarily unavailable." });
  }
};