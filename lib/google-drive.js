"use strict";

const crypto = require("node:crypto");
const { readUserFromRequest } = require("./plus");

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE = "https://oauth2.googleapis.com/revoke";
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const SCOPES = ["openid", "email", "profile", "https://www.googleapis.com/auth/drive.file"];

function config() {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const clientId = process.env.GOOGLE_CLIENT_ID || "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || "";
  const redirectUri = process.env.GOOGLE_DRIVE_REDIRECT_URI || "";
  const keyText = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY || "";
  let key = null;
  try {
    const decoded = Buffer.from(keyText, "base64");
    if (decoded.length === 32) key = decoded;
  } catch {}
  if (!/^https:\/\/[^/]+$/.test(url)) throw new Error("SUPABASE_URL is not configured.");
  if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured.");
  if (!clientId || !clientSecret || !redirectUri) throw new Error("Google OAuth is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_DRIVE_REDIRECT_URI.");
  if (!/^https:\/\/[^/]+\/api\/google-drive\/callback$/.test(redirectUri)) throw new Error("GOOGLE_DRIVE_REDIRECT_URI must be the HTTPS SparkOS /api/google-drive/callback URL.");
  if (!key) throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return { url, serviceKey, clientId, clientSecret, redirectUri, key };
}

function encrypt(plain, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

function decrypt(encoded, key) {
  const envelope = Buffer.from(encoded, "base64");
  if (envelope.length < 29) throw new Error("Stored credential is invalid.");
  const iv = envelope.subarray(0, 12);
  const tag = envelope.subarray(12, 28);
  const ciphertext = envelope.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

function dbHeaders(c) {
  return {
    apikey: c.serviceKey,
    Authorization: "Bearer " + c.serviceKey,
    "Content-Type": "application/json"
  };
}

async function db(c, path, init) {
  const response = await fetch(c.url + path, {
    ...init,
    headers: { ...dbHeaders(c), ...((init && init.headers) || {}) },
    cache: "no-store"
  });
  const body = await response.text();
  if (!response.ok) throw new Error("Connection storage failed (HTTP " + response.status + ").");
  if (!body) return null;
  try { return JSON.parse(body); } catch { return null; }
}

function query(values) {
  return new URLSearchParams(values).toString();
}

async function rpc(c, name, args) {
  return db(c, "/rest/v1/rpc/" + name, {
    method: "POST",
    body: JSON.stringify(args)
  });
}

function requireMethod(req, res, method) {
  if (req.method === method) return true;
  res.setHeader("Allow", method);
  res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED" });
  return false;
}

async function requireUser(req, res) {
  const user = await readUserFromRequest(req);
  if (!user) {
    res.status(401).json({ ok: false, error: "SIGN_IN_REQUIRED", message: "Sign in to SparkOS first." });
    return null;
  }
  if (user.isAnonymous) {
    res.status(403).json({ ok: false, error: "ACCOUNT_REQUIRED", message: "A registered SparkOS account is required." });
    return null;
  }
  return user;
}

function randomBase64Url(bytes) {
  return crypto.randomBytes(bytes).toString("base64url");
}

async function startConnect(req, res) {
  if (!requireMethod(req, res, "GET")) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const c = config();
  const state = randomBase64Url(32);
  const verifier = randomBase64Url(64);
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const stateHash = crypto.createHash("sha256").update(state).digest("hex");
  const now = Date.now();
  const expiresAt = new Date(now + 10 * 60 * 1000).toISOString();

  await rpc(c, "sparkos_drive_store_oauth_state", {
    p_state_hash: stateHash,
    p_user_id: user.id,
    p_encrypted_code_verifier: "\\x" + Buffer.from(encrypt(verifier, c.key), "base64").toString("hex"),
    p_expires_at: expiresAt
  });

  const params = {
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256"
  };
  res.status(200).json({ ok: true, authorizationUrl: GOOGLE_AUTH + "?" + query(params) });
}

async function claimState(c, state) {
  const hash = crypto.createHash("sha256").update(state).digest("hex");
  const rows = await rpc(c, "sparkos_drive_claim_oauth_state", {
    p_state_hash: hash,
    p_now: new Date().toISOString()
  });
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function callback(req, res) {
  if (!requireMethod(req, res, "GET")) return;
  const c = config();
  const params = req.query || {};
  const code = typeof params.code === "string" ? params.code : "";
  const state = typeof params.state === "string" ? params.state : "";
  if (!code || !state || code.length > 4096 || state.length > 256) {
    return res.status(400).json({ ok: false, error: "INVALID_OAUTH_CALLBACK" });
  }
  const claimed = await claimState(c, state);
  if (!claimed) return res.status(400).json({ ok: false, error: "OAUTH_STATE_INVALID_OR_EXPIRED" });

  const verifierEnvelope = typeof claimed.encrypted_code_verifier === "string"
    ? claimed.encrypted_code_verifier.replace(/^\\x/, "")
    : "";
  const verifier = decrypt(Buffer.from(verifierEnvelope, "hex").toString("base64"), c.key);

  const tokenResponse = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: query({
      code,
      client_id: c.clientId,
      client_secret: c.clientSecret,
      redirect_uri: c.redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier
    }),
    cache: "no-store"
  });
  const tokens = await tokenResponse.json();
  if (!tokenResponse.ok || !tokens.access_token) {
    console.warn("[SparkOS Drive] Google token exchange failed:", tokens.error || tokenResponse.status);
    return res.status(502).json({ ok: false, error: "GOOGLE_TOKEN_EXCHANGE_FAILED" });
  }

  const profileResponse = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: "Bearer " + tokens.access_token },
    cache: "no-store"
  });
  const profile = await profileResponse.json();
  if (!profileResponse.ok || !profile.sub) {
    return res.status(502).json({ ok: false, error: "GOOGLE_PROFILE_LOOKUP_FAILED" });
  }

  let refreshToken = tokens.refresh_token || "";
  if (!refreshToken) {
    const existing = await rpc(c, "sparkos_drive_get_connection", {
      p_user_id: claimed.user_id,
      p_google_subject: profile.sub
    });
    if (Array.isArray(existing) && existing[0]) {
      const stored = String(existing[0].encrypted_refresh_token || "").replace(/^\\x/, "");
      refreshToken = decrypt(Buffer.from(stored, "hex").toString("base64"), c.key);
    }
  }
  if (!refreshToken) {
    return res.status(400).json({
      ok: false,
      error: "GOOGLE_REFRESH_TOKEN_MISSING",
      message: "Google did not issue offline access. Remove SparkOS from your Google account's third-party access and connect again."
    });
  }

  const scopes = String(tokens.scope || SCOPES.join(" ")).split(/\s+/).filter(Boolean);
  const ciphertext = Buffer.from(encrypt(refreshToken, c.key), "base64");
  await rpc(c, "sparkos_drive_upsert_connection", {
    p_user_id: claimed.user_id,
    p_google_subject: profile.sub,
    p_google_email: typeof profile.email === "string" ? profile.email : null,
    p_encrypted_refresh_token: "\\x" + ciphertext.toString("hex"),
    p_granted_scopes: scopes
  });

  res.setHeader("Cache-Control", "no-store");
  res.status(200).send("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Google Drive connected · SparkOS</title></head><body style=\"font:16px system-ui;max-width:36rem;margin:12vh auto;padding:24px\"><h1>Google Drive connected</h1><p>Your Google account is now linked to SparkOS. You can close this tab and return to your desktop.</p><p><a href=\"/\">Return to SparkOS</a></p></body></html>");
}

async function getAccessToken(c, userId) {
  const rows = await rpc(c, "sparkos_drive_get_connection", {
    p_user_id: userId,
    p_google_subject: null
  });  const connection = Array.isArray(rows) ? rows[0] : null;
  if (!connection) return { error: "DRIVE_NOT_CONNECTED" };
  const envelope = String(connection.encrypted_refresh_token || "").replace(/^\\x/, "");
  const refreshToken = decrypt(Buffer.from(envelope, "hex").toString("base64"), c.key);
  const response = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: query({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    }),
    cache: "no-store"
  });
  const tokens = await response.json();
  if (!response.ok || !tokens.access_token) {
    if (tokens.error === "invalid_grant") {
      await rpc(c, "sparkos_drive_update_connection", {
        p_user_id: userId,
        p_status: "reauthorization_required",
        p_encrypted_refresh_token: null,
        p_last_used_at: null
      });
    }
    return { error: tokens.error === "invalid_grant" ? "GOOGLE_REAUTH_REQUIRED" : "GOOGLE_TOKEN_REFRESH_FAILED" };
  }
  if (tokens.refresh_token) {
    const bytes = Buffer.from(encrypt(tokens.refresh_token, c.key), "base64");
    await rpc(c, "sparkos_drive_update_connection", {
      p_user_id: userId,
      p_status: null,
      p_encrypted_refresh_token: "\\x" + bytes.toString("hex"),
      p_last_used_at: null
    });
  }
  await rpc(c, "sparkos_drive_update_connection", {
    p_user_id: userId,
    p_status: null,
    p_encrypted_refresh_token: null,
    p_last_used_at: new Date().toISOString()
  });
  return { accessToken: tokens.access_token, connection };
}

async function driveRequest(accessToken, url, init) {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: "Bearer " + accessToken, ...((init && init.headers) || {}) },
    cache: "no-store"
  });
  return response;
}

async function status(req, res) {
  if (!requireMethod(req, res, "GET")) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const c = config();
  const rows = await rpc(c, "sparkos_drive_get_connection", {
    p_user_id: user.id,
    p_google_subject: null
  });
  const connection = Array.isArray(rows) ? rows[0] : null;
  if (!connection) return res.status(200).json({ ok: true, connected: false, status: "disconnected", account: null });
  const state = connection.status === "reauthorization_required" ? "reauthorization_required" : "connected";
  return res.status(200).json({
    ok: true,
    connected: state === "connected",
    status: state,
    account: connection.google_email || null,
    grantedScopes: Array.isArray(connection.granted_scopes) ? connection.granted_scopes : []
  });
}


async function pickerConfig(req, res) {
  if (!requireMethod(req, res, "GET")) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const apiKey = process.env.GOOGLE_PICKER_API_KEY || process.env.GOOGLE_DRIVE_API_KEY || "";
  const projectNumber = process.env.GOOGLE_CLOUD_PROJECT_NUMBER || "";
  if (!apiKey || !/^\\d{6,20}$/.test(projectNumber)) {
    return res.status(503).json({
      ok: false,
      error: "PICKER_NOT_CONFIGURED",
      message: "Google Picker needs GOOGLE_PICKER_API_KEY and GOOGLE_CLOUD_PROJECT_NUMBER."
    });
  }
  const c = config();
  const auth = await getAccessToken(c, user.id);
  if (auth.error) return res.status(auth.error === "DRIVE_NOT_CONNECTED" ? 404 : 401).json({ ok: false, error: auth.error });
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).json({
    ok: true,
    apiKey,
    appId: projectNumber,
    accessToken: auth.accessToken
  });
}

async function files(req, res) {
  if (!requireMethod(req, res, "GET")) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const c = config();
  const auth = await getAccessToken(c, user.id);
  if (auth.error) return res.status(auth.error === "DRIVE_NOT_CONNECTED" ? 404 : 401).json({ ok: false, error: auth.error });
  const params = req.query || {};
  const pageSize = Math.max(1, Math.min(100, Number(params.pageSize) || 30));
  const driveParams = {
    pageSize: String(pageSize),
    orderBy: "modifiedTime desc",
    q: "trashed = false",
    fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,iconLink,parents)"
  };
  if (typeof params.pageToken === "string" && params.pageToken.length < 2048) driveParams.pageToken = params.pageToken;
  const response = await driveRequest(auth.accessToken, DRIVE_API + "/files?" + query(driveParams));
  const data = await response.json();
  if (!response.ok) return res.status(502).json({ ok: false, error: "GOOGLE_DRIVE_LIST_FAILED" });
  return res.status(200).json({ ok: true, files: data.files || [], nextPageToken: data.nextPageToken || null, account: auth.connection.google_email });
}

async function upload(req, res) {
  if (!requireMethod(req, res, "POST")) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const body = req.body || {};
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const mimeType = typeof body.mimeType === "string" ? body.mimeType : "application/octet-stream";
  const base64 = typeof body.contentBase64 === "string" ? body.contentBase64 : "";
  if (!name || name.length > 180 || !base64 || base64.length > 4 * 1024 * 1024) {
    return res.status(400).json({ ok: false, error: "INVALID_UPLOAD", message: "Provide a filename and base64 content under 3 MB." });
  }
  if (!/^[\w.+-]+\/[\w.+-]+$/.test(mimeType)) return res.status(400).json({ ok: false, error: "INVALID_MIME_TYPE" });
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length || bytes.length > 3 * 1024 * 1024) return res.status(413).json({ ok: false, error: "UPLOAD_TOO_LARGE" });
  const c = config();
  const auth = await getAccessToken(c, user.id);
  if (auth.error) return res.status(auth.error === "DRIVE_NOT_CONNECTED" ? 404 : 401).json({ ok: false, error: auth.error });

  const boundary = "sparkos_" + randomBase64Url(18);
  const metadata = { name };
  if (typeof body.parentId === "string" && /^[\w-]{5,200}$/.test(body.parentId)) metadata.parents = [body.parentId];
  const head = Buffer.from(
    "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
    JSON.stringify(metadata) + "\r\n--" + boundary + "\r\nContent-Type: " + mimeType + "\r\n\r\n"
  );
  const tail = Buffer.from("\r\n--" + boundary + "--");
  const payload = Buffer.concat([head, bytes, tail]);
  const response = await driveRequest(auth.accessToken, DRIVE_UPLOAD + "?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink", {
    method: "POST",
    headers: { "Content-Type": "multipart/related; boundary=" + boundary },
    body: payload
  });
  const data = await response.json();
  if (!response.ok) return res.status(502).json({ ok: false, error: "GOOGLE_DRIVE_UPLOAD_FAILED" });
  return res.status(201).json({ ok: true, file: data });
}

async function download(req, res) {
  if (!requireMethod(req, res, "GET")) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const fileId = typeof req.query?.fileId === "string" ? req.query.fileId : "";
  if (!/^[\w-]{5,200}$/.test(fileId)) return res.status(400).json({ ok: false, error: "INVALID_FILE_ID" });
  const c = config();
  const auth = await getAccessToken(c, user.id);
  if (auth.error) return res.status(auth.error === "DRIVE_NOT_CONNECTED" ? 404 : 401).json({ ok: false, error: auth.error });
  const metaResponse = await driveRequest(auth.accessToken, DRIVE_API + "/files/" + encodeURIComponent(fileId) + "?fields=id,name,mimeType");
  const meta = await metaResponse.json();
  if (!metaResponse.ok) return res.status(404).json({ ok: false, error: "DRIVE_FILE_NOT_FOUND" });
  const response = await driveRequest(auth.accessToken, DRIVE_API + "/files/" + encodeURIComponent(fileId) + "?alt=media");
  if (!response.ok) return res.status(502).json({ ok: false, error: "GOOGLE_DRIVE_DOWNLOAD_FAILED" });
  const bytes = Buffer.from(await response.arrayBuffer());
  const safeName = String(meta.name || "download").replace(/[\r\n"\\]/g, "_").slice(0, 180);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", meta.mimeType || "application/octet-stream");
  res.setHeader("Content-Disposition", "attachment; filename=\"" + safeName + "\"");
  res.setHeader("Content-Length", String(bytes.length));
  return res.status(200).send(bytes);
}

async function disconnect(req, res) {
  if (!requireMethod(req, res, "POST")) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const c = config();
  const rows = await rpc(c, "sparkos_drive_get_connection", {
    p_user_id: user.id,
    p_google_subject: null
  });  const row = Array.isArray(rows) ? rows[0] : null;
  let revoked = false;
  if (row) {
    try {
      const token = decrypt(Buffer.from(String(row.encrypted_refresh_token).replace(/^\\x/, ""), "hex").toString("base64"), c.key);
      const response = await fetch(GOOGLE_REVOKE, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: query({ token }),
        cache: "no-store"
      });
      revoked = response.ok;
    } catch {}
  }
  await rpc(c, "sparkos_drive_delete_connection", { p_user_id: user.id });
  return res.status(200).json({ ok: true, disconnected: true, googleRevocationConfirmed: revoked });
}

module.exports = {
  startConnect,
  callback,
  files,
  status,
  pickerConfig,
  upload,
  download,
  disconnect
};
