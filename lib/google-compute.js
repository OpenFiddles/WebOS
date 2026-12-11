"use strict";
const crypto = require("node:crypto");

const SCOPE = "https://www.googleapis.com/auth/compute.readonly";
let cachedToken = null;

function readConfig() {
  let account;
  try { account = JSON.parse(process.env.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON || ""); }
  catch { throw new Error("Google Cloud service-account JSON is missing or invalid."); }
  const projectId = String(process.env.GOOGLE_CLOUD_PROJECT_ID || account.project_id || "").trim();
  if (!projectId || projectId !== account.project_id ||
      account.type !== "service_account" ||
      typeof account.client_email !== "string" ||
      typeof account.private_key !== "string" ||
      typeof account.private_key_id !== "string") {
    throw new Error("Google Cloud service-account configuration is incomplete or mismatched.");
  }
  return { account, projectId };
}

function isConfigured() {
  try { readConfig(); return true; } catch { return false; }
}

function b64url(value) {
  return Buffer.from(value).toString("base64url");
}

async function accessToken() {
  const { account } = readConfig();
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60000) return cachedToken.value;

  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: account.private_key_id }));
  const claims = b64url(JSON.stringify({
    iss: account.client_email,
    scope: SCOPE,
    aud: account.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));
  const unsigned = header + "." + claims;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(unsigned), account.private_key).toString("base64url");
  const assertion = unsigned + "." + signature;
  const response = await fetch(account.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    }),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.access_token !== "string") {
    const reason = data.error_description || data.error || "OAuth token exchange failed.";
    throw new Error("Google Cloud authentication failed: " + String(reason).slice(0, 180));
  }
  cachedToken = { value: data.access_token, expiresAt: Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000 };
  return cachedToken.value;
}

async function listInstances() {
  const { projectId } = readConfig();
  const token = await accessToken();
  const url = new URL("https://compute.googleapis.com/compute/v1/projects/" + encodeURIComponent(projectId) + "/aggregated/instances");
  url.searchParams.set("maxResults", "500");
  url.searchParams.set("returnPartialSuccess", "true");
  const instances = [];
  let pageToken = "";
  do {
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = data.error?.message || "Compute Engine instance listing failed.";
      throw new Error("Google Cloud API: " + String(reason).slice(0, 220));
    }
    for (const [scope, group] of Object.entries(data.items || {})) {
      for (const item of group.instances || []) {
        instances.push({
          id: String(item.id || ""),
          name: String(item.name || ""),
          zone: String(item.zone || "").split("/").pop(),
          machineType: String(item.machineType || "").split("/").pop(),
          status: String(item.status || "UNKNOWN"),
          createdAt: item.creationTimestamp || null
        });
      }
    }
    pageToken = data.nextPageToken || "";
  } while (pageToken && instances.length < 2500);
  instances.sort((a, b) => a.name.localeCompare(b.name));
  return instances;
}

module.exports = { isConfigured, listInstances };
