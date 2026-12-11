"use strict";
const crypto = require("node:crypto");
const READ_SCOPE = "https://www.googleapis.com/auth/compute.readonly";
const WRITE_SCOPE = "https://www.googleapis.com/auth/compute";
const cachedTokens = new Map();
function readConfig() {
  let account;
  try { account = JSON.parse(process.env.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON || ""); } catch { throw new Error("Google Cloud service-account JSON is missing or invalid."); }
  const projectId = String(process.env.GOOGLE_CLOUD_PROJECT_ID || account.project_id || "").trim();
  if (!projectId || projectId !== account.project_id || account.type !== "service_account" || typeof account.client_email !== "string" || typeof account.private_key !== "string" || typeof account.private_key_id !== "string") throw new Error("Google Cloud service-account configuration is incomplete or mismatched.");
  return { account, projectId };
}
function isConfigured() { try { readConfig(); return true; } catch { return false; } }
function b64url(value) { return Buffer.from(value).toString("base64url"); }
async function accessToken(scope = READ_SCOPE) {
  const { account } = readConfig();
  const cached = cachedTokens.get(scope);
  if (cached && cached.expiresAt > Date.now() + 60000) return cached.value;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: account.private_key_id }));
  const claims = b64url(JSON.stringify({ iss: account.client_email, scope, aud: account.token_uri || "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const unsigned = header + "." + claims;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(unsigned), account.private_key).toString("base64url");
  const response = await fetch(account.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + signature }), cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.access_token !== "string") throw new Error("Google Cloud authentication failed: " + String(data.error_description || data.error || "OAuth token exchange failed.").slice(0, 180));
  cachedTokens.set(scope, { value: data.access_token, expiresAt: Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000 });
  return data.access_token;
}
async function fetchAllInstances(scope = READ_SCOPE) {
  const { projectId } = readConfig();
  const token = await accessToken(scope);
  const url = new URL("https://compute.googleapis.com/compute/v1/projects/" + encodeURIComponent(projectId) + "/aggregated/instances");
  url.searchParams.set("maxResults", "500");
  url.searchParams.set("returnPartialSuccess", "true");
  const instances = [];
  let pageToken = "";
  do {
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await fetch(url, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("Google Cloud API: " + String(data.error?.message || "Instance listing failed.").slice(0, 220));
    for (const group of Object.values(data.items || {})) for (const item of group.instances || []) instances.push({
      id: String(item.id || ""), name: String(item.name || ""), zone: String(item.zone || "").split("/").pop(),
      machineType: String(item.machineType || "").split("/").pop(), status: String(item.status || "UNKNOWN"),
      createdAt: item.creationTimestamp || null, labels: item.labels || {}
    });
    pageToken = data.nextPageToken || "";
  } while (pageToken && instances.length < 2500);
  return instances;
}
async function listInstances(ownerUserId) {
  return (await fetchAllInstances(READ_SCOPE))
    .filter(item => String(item.labels.sparkos_user_id || "") === String(ownerUserId))
    .map(({ labels, ...item }) => item).sort((a, b) => a.name.localeCompare(b.name));
}
async function stopAllManagedInstances() {
  const { projectId } = readConfig();
  const instances = await fetchAllInstances(WRITE_SCOPE);
  const managed = instances.filter(item => item.labels.sparkos_managed === "true" || (typeof item.labels.sparkos_user_id === "string" && item.labels.sparkos_user_id.length > 0));
  const running = managed.filter(item => item.status === "RUNNING");
  const token = await accessToken(WRITE_SCOPE);
  const results = await Promise.all(running.slice(0, 250).map(async item => {
    const url = "https://compute.googleapis.com/compute/v1/projects/" + encodeURIComponent(projectId) + "/zones/" + encodeURIComponent(item.zone) + "/instances/" + encodeURIComponent(item.name) + "/stop";
    try {
      const response = await fetch(url, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return { name: item.name, ok: false, error: String(data.error?.message || "Stop request rejected.").slice(0, 180) };
      return { name: item.name, ok: true, operation: data.name || null };
    } catch { return { name: item.name, ok: false, error: "Stop request could not be completed." }; }
  }));
  return { managedInstances: managed.length, runningInstances: running.length, stopRequestsSubmitted: results.filter(x => x.ok).length, failures: results.filter(x => !x.ok), skippedBeyondLimit: Math.max(0, running.length - 250) };
}
module.exports = { isConfigured, listInstances, stopAllManagedInstances };