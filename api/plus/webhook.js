"use strict";

// POST /api/plus/webhook
//
// Stripe webhook for SparkOS Plus. Verifies the Stripe-Signature header against
// the raw request body, then mirrors the subscription onto public.user_plans:
//
//   checkout.session.completed      -> Plus when the new subscription is active
//   customer.subscription.updated   -> follow the subscription status
//   customer.subscription.deleted   -> back to free
//
// Other event types are acknowledged and ignored. Without
// STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET this answers 503 rather than
// crashing, so the deployment keeps working before Stripe is connected.

const { verifyWebhookSignature, readStripeConfig, readSubscription } = require("../../lib/stripe");
const {
  PLAN_FREE,
  PLAN_PLUS,
  ACTIVE_STATUSES,
  writePlanRow,
  findPlanRowByStripe
} = require("../../lib/plus");

// Stripe signs the exact bytes it sent, so the JSON body parser has to stay out
// of the way for this one route.
module.exports.config = { api: { bodyParser: false } };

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

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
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
};
