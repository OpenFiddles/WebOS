"use strict";
const crypto = require("node:crypto");
const { readUserFromRequest } = require("../../lib/plus");
const { isConfigured, createSandboxJob, stopSandbox } = require("../../lib/vercel-sandbox.cjs");

function config() {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  let parsed; try { parsed = new URL(url); } catch { parsed = null; }
  if (!parsed || parsed.protocol !== "https:" || !key) throw new Error("Cloud Compute storage is not configured.");
  return { url, key };
}
async function rpc(c, name, body) {
  const response = await fetch(c.url + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { apikey: c.key, Authorization: "Bearer " + c.key, "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Cloud Compute account data is unavailable.");
  return data;
}
function bodyOf(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch {} }
  return {};
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ ok: false, message: "Method not allowed." }); }
  const user = await readUserFromRequest(req);
  if (!user) return res.status(401).json({ ok: false, message: "Sign in to SparkOS first." });
  if (user.isAnonymous) return res.status(403).json({ ok: false, message: "A registered SparkOS account is required." });
  const body = bodyOf(req);
  const runtime = body.runtime;
  const code = typeof body.code === "string" ? body.code : "";
  if (!["node", "python"].includes(runtime)) return res.status(400).json({ ok: false, message: "Choose Node.js or Python." });
  if (!code.trim() || code.length > 32768) return res.status(400).json({ ok: false, message: "Code must be between 1 and 32,768 characters." });
  if (!isConfigured()) return res.status(403).json({ ok: false, message: "Vercel Sandbox is disabled for customer compute. It is not an eligible SparkOS customer provider." });
  let c, sessionId, sandboxName;
  try {
    c = config();
    sessionId = crypto.randomUUID();
    const reservation = await rpc(c, "sparkos_reserve_vercel_sandbox_session", { p_user_id: user.id, p_session_id: sessionId });
    const reservationRow = Array.isArray(reservation) ? reservation[0] : reservation;
    if (!reservationRow || reservationRow.allowed !== true) return res.status(429).json({ ok: false, message: reservationRow?.reason || "Free compute is unavailable." });
    try {
      const created = await createSandboxJob({ sessionId, runtime, code });
      sandboxName = created.sandboxName;
      const activated = await rpc(c, "sparkos_update_vercel_sandbox_session", {
        p_session_id: sessionId, p_user_id: user.id,
        p_resource_name: created.sandboxName,
        p_provider_session_id: created.providerSessionId,
        p_command_id: created.commandId,
        p_status: "running", p_exit_code: null, p_output: null, p_end: false
      });
      if (activated !== true) {
        try { await stopSandbox(created.sandboxName); } catch {}
        await rpc(c, "sparkos_update_vercel_sandbox_session", {
          p_session_id: sessionId, p_user_id: user.id,
          p_resource_name: created.sandboxName,
          p_provider_session_id: created.providerSessionId,
          p_command_id: created.commandId,
          p_status: "stopped", p_exit_code: null,
          p_output: "[Sandbox start cancelled by the global Cloud Compute control.]",
          p_end: true
        }).catch(() => null);
        return res.status(403).json({ ok: false, message: "Cloud Compute was disabled or owner access changed before the sandbox started." });
      }
      return res.status(201).json({ ok: true, sessionId, provider: "Vercel Sandbox (internal)", status: "running", runtime, timeoutSeconds: 1200 });
    } catch (error) {
      if (sandboxName) { try { await stopSandbox(sandboxName); } catch {} }
      await rpc(c, "sparkos_update_vercel_sandbox_session", {
        p_session_id: sessionId, p_user_id: user.id,
        p_resource_name: sandboxName || null, p_provider_session_id: null,
        p_command_id: null, p_status: "failed", p_exit_code: null,
        p_output: "Sandbox startup failed.", p_end: true
      }).catch(() => null);
      throw error;
    }
  } catch (error) {
    console.error("[SparkOS Vercel Sandbox] Start failed:", error && error.message);
    return res.status(503).json({ ok: false, message: "The free sandbox could not be started. Check the Vercel Sandbox connection and try again." });
  }
};