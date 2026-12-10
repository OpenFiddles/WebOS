"use strict";

// SparkOS network API v1 — one serverless function for five public URLs.
//
//   GET  /api/network/v1/health        service probe
//   GET  /api/network/v1/capabilities  advertised capabilities
//   GET  /api/network/v1/policy        allowed and prohibited operations
//   POST /api/network/v1/resolve       public IPv4 DNS resolution
//   POST /api/network/v1/diagnostics   resolver connectivity checks
//
// The URLs above are unchanged; Vercel maps the last path segment onto `action`.
// Each action keeps the behaviour, methods, response shapes, status codes and
// messages it had as a separate file.

const { requireOrigin, rateAllowed, normalizeHostname, resolveIPv4 } = require("../../../lib/network");

function actionFromRequest(req) {
  const query = req && req.query;
  if (query && typeof query.action === "string") return query.action.toLowerCase();
  const path = String((req && req.url) || "").split("?")[0].replace(/\/+$/, "");
  const segment = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  return segment || "";
}

const health = (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ ok: true, service: "webos-network", version: 1, runtime: "vercel-node", transport: "request-response" });
};

const capabilities = (_req, res) =>
  res.status(200).json({ ok: true, version: 1, services: { dns: true, ipv4: true, diagnostics: true, tcpRelay: false, persistentTunnel: false }, integrations: { webosApi: true, unkernelOptional: true, upstreamWispIndependent: true }, limits: { dnsRecordTypes: ["A"], maxHostnameLength: 253, requestRatePerMinute: 60 } });

const policy = (_req, res) =>
  res.status(200).json({ ok: true, version: 1, access: "approved-webos-origin", unkernelRequiresWebOSApi: false, unkernelMayUseIndependentNetworking: true, allowedOperations: ["public-ipv4-dns-resolution", "connectivity-diagnostics"], prohibitedOperations: ["arbitrary-proxy", "arbitrary-tcp-relay", "persistent-tunnel"] });

const resolve = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED" });
  if (!requireOrigin(req, res)) return;
  if (!rateAllowed(req)) return res.status(429).json({ ok: false, error: "RATE_LIMITED", message: "DNS request limit reached. Try again shortly." });
  let hostname;
  try {
    hostname = normalizeHostname(req.body?.hostname);
  } catch (e) {
    return res.status(400).json({ ok: false, error: "INVALID_HOSTNAME", message: e.message });
  }
  try {
    return res.status(200).json({ ok: true, ...(await resolveIPv4(hostname)) });
  } catch (e) {
    return res.status(502).json({ ok: false, error: "DNS_RESOLUTION_FAILED", hostname, message: e?.message || "DNS resolution failed." });
  }
};

const diagnostics = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED" });
  if (!requireOrigin(req, res)) return;
  if (!rateAllowed(req)) return res.status(429).json({ ok: false, error: "RATE_LIMITED", message: "Network diagnostics limit reached. Try again shortly." });
  const checks = await Promise.all(
    ["deb.debian.org", "security.debian.org"].map(async hostname => {
      try {
        return { hostname, ok: true, ...(await resolveIPv4(hostname)) };
      } catch (e) {
        return { hostname, ok: false, error: e?.message || "DNS resolution failed." };
      }
    })
  );
  return res.status(checks.every(x => x.ok) ? 200 : 502).json({ ok: checks.every(x => x.ok), checks });
};

const ACTIONS = { health, capabilities, policy, resolve, diagnostics };

module.exports = async (req, res) => {
  const action = actionFromRequest(req);
  const handler = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null;
  if (!handler) {
    return res.status(404).json({ ok: false, error: "NOT_FOUND", message: "Unknown network action." });
  }
  return handler(req, res);
};
