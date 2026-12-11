"use strict";
const { readUserFromRequest } = require("../../lib/plus");
const { getSandbox, stopSandbox, pollSandboxCommand } = require("../../lib/vercel-sandbox.cjs");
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
  if (!response.ok) throw new Error("Cloud Compute session data is unavailable.");
  return data;
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!["GET", "DELETE"].includes(req.method)) { res.setHeader("Allow", "GET, DELETE"); return res.status(405).json({ ok: false, message: "Method not allowed." }); }
  const user = await readUserFromRequest(req);
  if (!user) return res.status(401).json({ ok: false, message: "Sign in to SparkOS first." });
  if (user.isAnonymous) return res.status(403).json({ ok: false, message: "A registered SparkOS account is required." });
  const id = String(req.query?.id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({ ok: false, message: "A valid sandbox session ID is required." });
  try {
    const c = config();
    const rows = await rpc(c, "sparkos_get_vercel_sandbox_session", { p_session_id: id, p_user_id: user.id });
    const session = Array.isArray(rows) ? rows[0] : null;
    if (!session) return res.status(404).json({ ok: false, message: "Sandbox session not found." });
    if (req.method === "DELETE") {
      if (session.status === "running" && session.provider_resource_id) await stopSandbox(session.provider_resource_id);
      await rpc(c, "sparkos_update_vercel_sandbox_session", {
        p_session_id: id, p_user_id: user.id, p_resource_name: session.provider_resource_id || null,
        p_provider_session_id: session.provider_session_id || null, p_command_id: session.command_id || null,
        p_status: "stopped", p_exit_code: null, p_output: "[Stopped by account owner.]", p_end: true
      });
      return res.status(200).json({ ok: true, sessionId: id, status: "stopped" });
    }
    if (session.status !== "running" || !session.provider_resource_id || !session.command_id) {
      return res.status(200).json({ ok: true, sessionId: id, status: session.status, exitCode: session.exit_code, output: session.output || "" });
    }
    if (Date.now() - Date.parse(session.started_at) >= 20 * 60 * 1000) {
      try { await stopSandbox(session.provider_resource_id); } catch {}
      await rpc(c, "sparkos_update_vercel_sandbox_session", {
        p_session_id: id, p_user_id: user.id, p_resource_name: session.provider_resource_id,
        p_provider_session_id: session.provider_session_id || null, p_command_id: session.command_id,
        p_status: "finished", p_exit_code: null, p_output: "[20-minute sandbox session limit reached.]",
        p_end: true
      });
      return res.status(200).json({ ok: true, sessionId: id, status: "finished", exitCode: null, output: "[20-minute sandbox session limit reached.]" });
    }
    try {
      const result = await pollSandboxCommand(session.provider_resource_id, session.command_id);
      if (!result.done) return res.status(200).json({ ok: true, sessionId: id, status: "running" });
      try { await stopSandbox(session.provider_resource_id); } catch {}
      const output = String(result.output || "").slice(0, 16000);
      await rpc(c, "sparkos_update_vercel_sandbox_session", {
        p_session_id: id, p_user_id: user.id, p_resource_name: session.provider_resource_id,
        p_provider_session_id: session.provider_session_id || null, p_command_id: session.command_id,
        p_status: "finished", p_exit_code: result.exitCode, p_output: output, p_end: true
      });
      return res.status(200).json({ ok: true, sessionId: id, status: "finished", exitCode: result.exitCode, output });
    } catch (error) {
      console.error("[SparkOS Vercel Sandbox] Poll failed:", error && error.message);
      return res.status(200).json({ ok: true, sessionId: id, status: "running" });
    }
  } catch (error) {
    console.error("[SparkOS Vercel Sandbox] Session lookup failed:", error && error.message);
    return res.status(503).json({ ok: false, message: "Sandbox status is temporarily unavailable." });
  }
};