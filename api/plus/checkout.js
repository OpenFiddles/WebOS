"use strict";

// POST /api/plus/checkout
//
// Creates a Stripe Checkout Session in subscription mode for the signed-in user
// and returns its hosted URL. Until STRIPE_SECRET_KEY and
// STRIPE_PRICE_PLUS_MONTHLY exist this answers 503 with a clear message instead
// of failing, so the site keeps working before payments are connected.

const { readUserFromRequest } = require("../../lib/plus");
const { readStripeConfig, createPlusCheckoutSession } = require("../../lib/stripe");

const NOT_CONFIGURED =
  "SparkOS Plus checkout is not configured on this deployment yet. No payment has been taken.";

function siteOrigin(req) {
  const configured = String(process.env.SPARKOS_SITE_URL || "").replace(/\/+$/, "");
  if (/^https?:\/\/[^/]+$/.test(configured)) return configured;
  const host = String((req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "")
    .split(",")[0]
    .trim();
  const proto = String((req.headers && req.headers["x-forwarded-proto"]) || "https")
    .split(",")[0]
    .trim();
  if (!host) return "https://sparkos-xistu.vercel.app";
  return (proto === "http" ? "http" : "https") + "://" + host;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, code: "METHOD_NOT_ALLOWED", message: "Method not allowed." });
  }

  const stripe = readStripeConfig();
  if (!stripe.checkoutConfigured) {
    return res.status(503).json({ ok: false, code: "PAYMENTS_NOT_CONFIGURED", message: NOT_CONFIGURED });
  }

  const user = await readUserFromRequest(req);
  if (!user) {
    return res.status(401).json({
      ok: false,
      code: "SIGN_IN_REQUIRED",
      message: "Sign in to SparkOS in the desktop app before upgrading to Plus."
    });
  }
  if (user.isAnonymous) {
    return res.status(403).json({
      ok: false,
      code: "ACCOUNT_REQUIRED",
      message: "Upgrade needs an account with an email address. Sign in with email or a linked provider first."
    });
  }

  const origin = siteOrigin(req);
  try {
    const session = await createPlusCheckoutSession({
      userId: user.id,
      email: user.email,
      successUrl: origin + "/?plus=checkout-success",
      cancelUrl: origin + "/?plus=checkout-cancelled"
    });
    if (!session || typeof session.url !== "string") {
      throw new Error("Stripe did not return a checkout URL.");
    }
    return res.status(200).json({ ok: true, url: session.url, sessionId: session.id || null });
  } catch (error) {
    console.error("[SparkOS Plus] Checkout session failed:", error && error.message);
    return res.status(502).json({
      ok: false,
      code: "CHECKOUT_FAILED",
      message: "Could not start checkout. No payment has been taken. Please try again in a moment."
    });
  }
};
