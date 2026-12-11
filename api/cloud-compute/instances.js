"use strict";
const { readUserFromRequest } = require("../../lib/plus");
const { listInstances } = require("../../lib/google-compute");

function config() {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  let parsed;
  try { parsed = new URL(url); } catch { parsed = null; }
  if (!parsed || parsed.protocol !== "https:" || !key) throw new Error("Entitlement storage is not configured.");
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
    if (!active || tier === "free") return res.status(403).json({ ok: false, message: "Your SparkOS plan does not include Cloud Compute access." });

    const instances = await listInstances();
    return res.status(200).json({
      ok: true,
      provider: "Google Compute Engine",
      projectId: process.env.GOOGLE_CLOUD_PROJECT_ID,
      instances,
      totals: {
        instances: instances.length,
        running: instances.filter(item => item.status === "RUNNING").length
      }
    });
  } catch (error) {
    console.error("[SparkOS Cloud Compute] Instance inventory failed:", error && error.message);
    return res.status(503).json({ ok: false, message: error instanceof Error ? error.message : "Google Cloud inventory is unavailable." });
  }
};
