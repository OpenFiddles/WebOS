"use strict";
const DEFAULT_PROJECT_ID = "prj_o6fVH2Yx2fWTqUSb47KyJFCU5FeT";
const DEFAULT_TEAM_ID = "team_BeaL6BvoBpSbIAEPoRLzJ2w4";
const SESSION_LIMIT_MS = 20 * 60 * 1000;

function authOptions() {
  const options = {
    projectId: process.env.VERCEL_PROJECT_ID || DEFAULT_PROJECT_ID,
    teamId: process.env.VERCEL_TEAM_ID || process.env.VERCEL_ORG_ID || DEFAULT_TEAM_ID
  };
  if (process.env.VERCEL_TOKEN) options.token = process.env.VERCEL_TOKEN;
  return options;
}
function hasCredentials() {
  return Boolean(process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL_TOKEN);
}
function isConfigured() {
  return process.env.SPARKOS_ENABLE_INTERNAL_VERCEL_SANDBOX === "true" &&
    process.env.SPARKOS_VERIFIED_VERCEL_PRO_PLAN === "true" &&
    hasCredentials();
}
async function sdk() {
  if (!hasCredentials()) throw new Error("Vercel Sandbox authentication is unavailable.");
  const module = await import("@vercel/sandbox");
  const Sandbox = module.Sandbox || module.default?.Sandbox;
  if (!Sandbox) throw new Error("Vercel Sandbox SDK could not be loaded.");
  return Sandbox;
}
async function createSandboxJob({ sessionId, runtime, code }) {
  if (!isConfigured()) throw new Error("Vercel Sandbox is disabled for customer compute and internal testing is not enabled.");
  const Sandbox = await sdk();
  const sandbox = await Sandbox.create({
    ...authOptions(),
    name: "sparkos-" + sessionId,
    image: "vercel/sandbox/universal:latest",
    resources: { vcpus: 1 },
    timeout: SESSION_LIMIT_MS,
    persistent: false,
    networkPolicy: "deny-all",
    tags: { sparkos_managed: "true", sparkos_session: sessionId, sparkos_runtime: runtime }
  });
  try {
    const cmd = runtime === "python" ? "python3" : "node";
    const args = runtime === "python" ? ["-c", code] : ["-e", code];
    const command = await sandbox.runCommand({
      cmd, args, detached: true, timeoutMs: SESSION_LIMIT_MS
    });
    return { sandboxName: sandbox.name, commandId: command.id, providerSessionId: command.sessionId || null };
  } catch (error) {
    try { await sandbox.stop(); } catch {}
    throw error;
  }
}
async function getSandbox(name) {
  const Sandbox = await sdk();
  return Sandbox.get({ ...authOptions(), name });
}
async function stopSandbox(name) {
  const sandbox = await getSandbox(name);
  await sandbox.stop();
}
async function pollSandboxCommand(name, commandId) {
  const sandbox = await getSandbox(name);
  const command = await sandbox.getCommand(commandId);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const finished = await command.wait({ signal: controller.signal });
    const stdout = await finished.stdout().catch(() => "");
    const stderr = await finished.stderr().catch(() => "");
    return {
      done: true,
      exitCode: typeof finished.exitCode === "number" ? finished.exitCode : null,
      output: String(stdout || "") + (stderr ? "\n[stderr]\n" + String(stderr) : "")
    };
  } catch (error) {
    if (controller.signal.aborted || error?.name === "AbortError" || error?.name === "TimeoutError") return { done: false };
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
async function stopAllManagedSandboxes(supabaseRpc) {
  const rows = await supabaseRpc("sparkos_list_active_vercel_sandbox_sessions", {});
  const sessions = Array.isArray(rows) ? rows : [];
  const results = await Promise.all(sessions.map(async session => {
    try {
      if (session.provider_resource_id) await stopSandbox(session.provider_resource_id);
      await supabaseRpc("sparkos_update_vercel_sandbox_session", {
        p_session_id: session.id,
        p_user_id: session.user_id,
        p_resource_name: session.provider_resource_id || null,
        p_provider_session_id: null,
        p_command_id: session.command_id || null,
        p_status: "stopped",
        p_exit_code: null,
        p_output: "[Stopped by SparkOS owner.]",
        p_end: true
      });
      return { id: session.id, ok: true };
    } catch (error) {
      return { id: session.id, ok: false, error: error instanceof Error ? error.message.slice(0, 180) : "Stop failed." };
    }
  }));
  return {
    managedSandboxes: sessions.length,
    stopRequestsSubmitted: results.filter(item => item.ok).length,
    failures: results.filter(item => !item.ok)
  };
}
module.exports = {
  isConfigured, createSandboxJob, getSandbox, stopSandbox,
  pollSandboxCommand, stopAllManagedSandboxes
};