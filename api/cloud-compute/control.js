"use strict";
const { readUserFromRequest } = require("../../lib/plus");
const { stopAllManagedInstances } = require("../../lib/google-compute");
const { stopAllManagedSandboxes } = require("../../lib/vercel-sandbox.cjs");
function config() {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, ""), key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  let parsed; try { parsed = new URL(url); } catch { parsed = null; }
  if (!parsed || parsed.protocol !== "https:" || !key) throw new Error("Cloud Compute storage is not configured.");
  return { url, key };
}
async function rpc(c, name, body) {
  const response = await fetch(c.url + "/rest/v1/rpc/" + name, { method: "POST", headers: { apikey: c.key, Authorization: "Bearer " + c.key, "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Cloud Compute control update failed.");
  return data;
}
function bodyOf(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch {} }
  return {};
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!["GET", "POST"].includes(req.method)) { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ ok: false, message: "Method not allowed." }); }
  const user = await readUserFromRequest(req);
  if (!user) return res.status(401).json({ ok: false, message: "Sign in to SparkOS first." });
  if (user.isAnonymous) return res.status(403).json({ ok: false, message: "A registered SparkOS account is required." });
  try {
    const c = config();
    const entitlements = await rpc(c, "sparkos_get_cloud_compute_entitlement", { p_user_id: user.id });
    const owner = Array.isArray(entitlements) && entitlements.some(row => row.status === "active" && row.access_tier === "owner_free" && (!row.expires_at || Date.parse(row.expires_at) > Date.now()));
    if (!owner) return res.status(403).json({ ok: false, message: "Owner permission is required." });
    if (req.method === "GET") {
      const rows = await rpc(c, "sparkos_get_cloud_compute_control", {});
      const row = Array.isArray(rows) ? rows[0] : null;
      if (!row) throw new Error("Cloud Compute control state is unavailable.");
      return res.status(200).json({ ok: true, enabled: row.enabled === true, reason: row.reason || null, updatedAt: row.updated_at || null });
    }
    const body = bodyOf(req);
    if (typeof body.enabled !== "boolean") return res.status(400).json({ ok: false, message: "Choose whether Cloud Compute is enabled." });
    const reason = body.enabled ? "Cloud Compute available" : String(body.reason || "Disabled by owner").slice(0, 240);
    const rows = await rpc(c, "sparkos_set_cloud_compute_control", { p_enabled: body.enabled, p_reason: reason, p_actor: user.id });
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) throw new Error("Cloud Compute control state could not be saved.");
    let shutdown = null;
    if (!body.enabled) {
      let google = null, vercel = null;
      try { google = await stopAllManagedInstances(); }
      catch (error) { google = { stopRequestsSubmitted: 0, failures: [{ error: error instanceof Error ? error.message : "Google Cloud stop permission is unavailable." }] }; }
      try { vercel = await stopAllManagedSandboxes((name, args) => rpc(c, name, args)); }
      catch (error) { vercel = { stopRequestsSubmitted: 0, failures: [{ error: error instanceof Error ? error.message : "Vercel Sandbox shutdown failed." }] }; }
      shutdown = { google, vercel };
    }
    return res.status(200).json({ ok: true, enabled: row.enabled === true, reason: row.reason || null, updatedAt: row.updated_at || null, shutdown });
  } catch (error) {
    console.error("[SparkOS Cloud Compute] Owner control failed:", error && error.message);
    return res.status(503).json({ ok: false, message: "Cloud Compute control is unavailable." });
  }
};