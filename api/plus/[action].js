"use strict";

// SparkOS Plus API — one serverless function for three public URLs.
//
//   POST /api/plus/checkout      create a Stripe Checkout Session (subscription mode)
//   GET  /api/plus/entitlements  answer "is this user on Plus?" plus the extras
//   POST /api/plus/webhook       verify a Stripe webhook and mirror the plan
//
// The URLs above are unchanged; Vercel maps the last path segment onto `action`.
// Each action keeps the behaviour, methods, response shapes, status codes and
// messages it had as a separate file.

const { readUserFromRequest, getUserEntitlements, freeEntitlements } = require("../../lib/plus");
const {
  PLAN_FREE,
  PLAN_PLUS,
  ACTIVE_STATUSES,
  writePlanRow,
  findPlanRowByStripe,
  createBillingOrder
} = require("../../lib/plus");
const {
  readStripeConfig,
  createPlusCheckoutSession,
  verifyWebhookSignature,
  readSubscription
} = require("../../lib/stripe");

// Stripe signs the exact bytes it sent, so the JSON body parser has to stay out
// of the way. Checkout and entitlements never read the body, so this is safe
// for all three actions.
module.exports.config = { api: { bodyParser: false } };

function actionFromRequest(req) {
  const query = req && req.query;
  if (query && typeof query.action === "string") return query.action.toLowerCase();
  const path = String((req && req.url) || "").split("?")[0].replace(/\/+$/, "");
  const segment = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  return segment || "";
}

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

async function checkout(req, res) {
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
}

async function orderRequest(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, code: "METHOD_NOT_ALLOWED", message: "Method not allowed." });
  }
  const user = await readUserFromRequest(req);
  if (!user) {
    return res.status(401).json({ ok: false, code: "SIGN_IN_REQUIRED", message: "Sign in to request Plus." });
  }
  if (user.isAnonymous) {
    return res.status(403).json({ ok: false, code: "ACCOUNT_REQUIRED", message: "A registered account is required." });
  }
  try {
    const order = await createBillingOrder(user.id);
    return res.status(201).json({
      ok: true,
      orderId: order.order_id,
      status: order.status,
      message: "Order request created. No payment has been taken and Plus has not been activated."
    });
  } catch (error) {
    console.error("[SparkOS Plus] Order request failed:", error && error.message);
    return res.status(503).json({
      ok: false,
      code: "ORDER_REQUEST_FAILED",
      message: "Could not create an order request. No payment has been taken."
    });
  }
}

async function entitlements(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, message: "Method not allowed." });
  }

  const paymentsConfigured = readStripeConfig().checkoutConfigured;
  const user = await readUserFromRequest(req);

  if (!user) {
    return res.status(200).json({
      ok: true,
      signedIn: false,
      user: null,
      ...freeEntitlements({ paymentsConfigured })
    });
  }

  const entitlementsResult = await getUserEntitlements(user.id, { paymentsConfigured });
  return res.status(200).json({
    ok: true,
    signedIn: true,
    user: { id: user.id, email: user.email, isAnonymous: user.isAnonymous },
    ...entitlementsResult
  });
}

async function readRawBody(req) {
  if (typeof req.body === "string") return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
  const chunks = [];
  for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function periodEnd(subscription) {
  const seconds = Number(subscription && subscription.current_period_end);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
}

async function syncSubscription(userId, subscription) {
  const status = String((subscription && subscription.status) || "").toLowerCase();
  const plus = ACTIVE_STATUSES.has(status);
  await writePlanRow({
    user_id: userId,
    plan: plus ? PLAN_PLUS : PLAN_FREE,
    stripe_customer_id:
      (subscription && (typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id)) ||
      null,
    stripe_subscription_id: (subscription && subscription.id) || null,
    subscription_status: status || null,
    current_period_end: periodEnd(subscription)
  });
  return { userId, plan: plus ? PLAN_PLUS : PLAN_FREE, status: status || null };
}

async function handleCheckoutCompleted(session) {
  if (!session || session.mode !== "subscription") return null;
  const subscriptionId =
    typeof session.subscription === "string" ? session.subscription : session.subscription?.id || null;
  const customerId =
    typeof session.customer === "string" ? session.customer : session.customer?.id || null;
  const userId =
    session.client_reference_id || (session.metadata && session.metadata.user_id) || null;

  let resolvedUserId = userId;
  if (!resolvedUserId) {
    const existing = await findPlanRowByStripe({ customerId, subscriptionId });
    resolvedUserId = existing ? existing.user_id : null;
  }
  if (!resolvedUserId) return null;

  // Read the subscription rather than trusting the session: the authoritative
  // status and period end live on the subscription object.
  if (!subscriptionId) {
    await writePlanRow({
      user_id: resolvedUserId,
      plan: PLAN_FREE,
      stripe_customer_id: customerId,
      stripe_subscription_id: null,
      subscription_status: null,
      current_period_end: null
    });
    return { userId: resolvedUserId, plan: PLAN_FREE, status: null };
  }
  const subscription = await readSubscription(subscriptionId);
  return syncSubscription(resolvedUserId, subscription);
}

async function handleSubscriptionChange(subscription, deleted) {
  if (!subscription || !subscription.id) return null;
  const customerId =
    typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id || null;
  let userId = subscription.metadata && subscription.metadata.user_id;
  if (!userId) {
    const existing = await findPlanRowByStripe({ customerId, subscriptionId: subscription.id });
    userId = existing ? existing.user_id : null;
  }
  if (!userId) return null;

  if (deleted) {
    await writePlanRow({
      user_id: userId,
      plan: PLAN_FREE,
      stripe_customer_id: customerId,
      stripe_subscription_id: subscription.id,
      subscription_status: "canceled",
      current_period_end: periodEnd(subscription)
    });
    return { userId, plan: PLAN_FREE, status: "canceled" };
  }
  return syncSubscription(userId, subscription);
}

async function handleEvent(event) {
  const object = (event && event.data && event.data.object) || null;
  switch (event && event.type) {
    case "checkout.session.completed":
      return handleCheckoutCompleted(object);
    case "customer.subscription.updated":
      return handleSubscriptionChange(object, false);
    case "customer.subscription.deleted":
      return handleSubscriptionChange(object, true);
    default:
      return null;
  }
}

async function webhook(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, message: "Method not allowed." });
  }

  const stripe = readStripeConfig();
  if (!stripe.webhookConfigured) {
    return res.status(503).json({
      ok: false,
      code: "PAYMENTS_NOT_CONFIGURED",
      message: "Stripe webhooks are not configured on this deployment. No plan state was changed."
    });
  }

  const payload = await readRawBody(req);
  if (!verifyWebhookSignature(payload, req.headers["stripe-signature"], stripe.webhookSecret)) {
    return res.status(400).json({ ok: false, code: "INVALID_SIGNATURE", message: "Invalid Stripe signature." });
  }

  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return res.status(400).json({ ok: false, code: "INVALID_PAYLOAD", message: "Webhook body was not valid JSON." });
  }

  try {
    const result = await handleEvent(event);
    return res.status(200).json({ received: true, type: event.type, handled: Boolean(result), result });
  } catch (error) {
    // 5xx makes Stripe retry, which is what we want when plan storage is down.
    console.error("[SparkOS Plus] Webhook failed for", event && event.type, "-", error && error.message);
    return res.status(500).json({ ok: false, code: "WEBHOOK_FAILED", message: "Webhook handling failed." });
  }
}

const ACTIONS = { checkout, entitlements, webhook, order: orderRequest };

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const action = actionFromRequest(req);
  const handler = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null;
  if (!handler) {
    return res.status(404).json({ ok: false, code: "NOT_FOUND", message: "Unknown Plus action." });
  }
  return handler(req, res);
};
