"use strict";
const { readUserFromRequest } = require("../../lib/plus");
const { isConfigured } = require("../../lib/google-compute");
function config() {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  let parsed;
  try { parsed = new URL(url); } catch { parsed = null; }
  if (!parsed || parsed.protocol !== "https:" || !key) throw new Error("Cloud Compute entitlement storage is not configured.");
  return { url, key };
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ ok: false, message: "Method not allowed." }); }
  const user = await readUserFromRequest(req);
  if (!user) return res.status(401).json({ ok: false, message: "Sign in to SparkOS first." });
  if (user.isAnonymous) return res.status(403).json({ ok: false, message: "A registered SparkOS account is required." });
  try {
    const c = config();
    const response = await fetch(c.url + "/rest/v1/rpc/sparkos_get_cloud_compute_entitlement", {
      method: "POST",
      headers: { apikey: c.key, Authorization: "Bearer " + c.key, "Content-Type": "application/json" },
      body: JSON.stringify({ p_user_id: user.id }),
      cache: "no-store"
    });
    if (!response.ok) throw new Error("Entitlement lookup failed.");
    const rows = await response.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    const expiry = row && row.expires_at ? Date.parse(row.expires_at) : null;
    const active = !!row && row.status === "active" && (!expiry || expiry > Date.now());
    const tier = active && ["owner_free", "pro", "ultimate"].includes(row.access_tier) ? row.access_tier : "free";
    return res.status(200).json({
      ok: true,
      signedIn: true,
      entitlement: { tier, status: row ? active ? "active" : row.status : "inactive", expiresAt: row?.expires_at || null, entitled: active && tier !== "free" },
      provider: { configured: isConfigured(), name: isConfigured() ? "Google Compute Engine" : null },
      resources: { instances: 0, running: 0 },
      limits: { instanceCap: 0, usageBillingEnabled: false }
    });
  } catch (error) {
    console.error("[SparkOS Cloud Compute] Status lookup failed:", error && error.message);
    return res.status(503).json({ ok: false, message: "Cloud Compute access is temporarily unavailable. No resource action was performed." });
  }
};
