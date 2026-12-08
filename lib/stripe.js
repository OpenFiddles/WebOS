"use strict";

// Minimal Stripe layer for SparkOS Plus.
//
// The official stripe SDK is not a dependency of this project, and this only
// needs two things: create a Checkout Session and verify a webhook signature.
// Both are plain HTTPS + HMAC-SHA256, so they are implemented here on `fetch`
// and `node:crypto` instead of adding a package.
//
// Configuration is read from the environment on every call, never at import
// time, so a missing key can be reported by a route instead of crashing it.

const crypto = require("node:crypto");

const STRIPE_API = "https://api.stripe.com/v1";
const SIGNATURE_TOLERANCE_SECONDS = 300;

function readStripeConfig() {
  const secretKey = String(process.env.STRIPE_SECRET_KEY || "");
  const webhookSecret = String(process.env.STRIPE_WEBHOOK_SECRET || "");
  const pricePlusMonthly = String(process.env.STRIPE_PRICE_PLUS_MONTHLY || "");
  return {
    secretKey,
    webhookSecret,
    pricePlusMonthly,
    // Checkout needs a secret key and the Plus price. The webhook needs a
    // secret key and its signing secret.
    checkoutConfigured: Boolean(secretKey && pricePlusMonthly),
    webhookConfigured: Boolean(secretKey && webhookSecret)
  };
}

// Stripe's API is form-encoded: line_items[0][price]=price_123. Nested objects
// and arrays are flattened to that shape.
function encodeParams(value, form, prefix) {
  const target = form || new URLSearchParams();
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined || entry === null || entry === "") continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(entry)) {
      entry.forEach((item, index) => encodeParams({ [index]: item }, target, name));
      continue;
    }
    if (typeof entry === "object") {
      encodeParams(entry, target, name);
      continue;
    }
    target.append(name, String(entry));
  }
  return target;
}

async function stripeRequest(path, params, method) {
  const { secretKey } = readStripeConfig();
  if (!secretKey) throw new Error("Stripe is not configured: STRIPE_SECRET_KEY is missing.");
  const verb = method || "POST";
  const response = await fetch(STRIPE_API + path, {
    method: verb,
    headers: {
      Authorization: "Bearer " + secretKey,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: verb === "GET" ? undefined : encodeParams(params || {}).toString(),
    cache: "no-store"
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data && data.error && data.error.message;
    throw new Error(message || `Stripe returned HTTP ${response.status}.`);
  }
  return data;
}

function createPlusCheckoutSession(session) {
  const { pricePlusMonthly } = readStripeConfig();
  if (!pricePlusMonthly) {
    throw new Error("Stripe is not configured: STRIPE_PRICE_PLUS_MONTHLY is missing.");
  }
  const payload = {
    mode: "subscription",
    client_reference_id: session.userId,
    line_items: [{ price: pricePlusMonthly, quantity: 1 }],
    subscription_data: { metadata: { user_id: session.userId, plan: "plus" } },
    metadata: { user_id: session.userId, plan: "plus" },
    success_url: session.successUrl,
    cancel_url: session.cancelUrl,
    allow_promotion_codes: true
  };
  // Attaching the email up front avoids a redundant address step, but Stripe
  // rejects it when the customer already exists, so it stays optional.
  if (session.email) payload.customer_email = session.email;
  return stripeRequest("/checkout/sessions", payload);
}

function readSubscription(subscriptionId) {
  return stripeRequest(`/subscriptions/${encodeURIComponent(subscriptionId)}`, {}, "GET");
}

// Stripe-Signature: t=1699999999,v1=hex,v1=hex (older and newer signatures can
// be listed together). The signed payload is "<timestamp>.<raw body>".
function verifyWebhookSignature(payload, signatureHeader, secret) {
  if (!payload || !signatureHeader || !secret) return false;
  const parts = String(signatureHeader).split(",").map(part => part.trim());
  const timestamp = (parts.find(part => part.startsWith("t=")) || "").slice(2);
  const signatures = parts.filter(part => part.startsWith("v1=")).map(part => part.slice(3));
  if (!timestamp || !signatures.length) return false;

  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > SIGNATURE_TOLERANCE_SECONDS) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`, "utf8")
    .digest();
  return signatures.some(signature => {
    let candidate;
    try {
      candidate = Buffer.from(signature, "hex");
    } catch {
      return false;
    }
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  });
}

module.exports = {
  STRIPE_API,
  SIGNATURE_TOLERANCE_SECONDS,
  readStripeConfig,
  encodeParams,
  stripeRequest,
  createPlusCheckoutSession,
  readSubscription,
  verifyWebhookSignature
};
