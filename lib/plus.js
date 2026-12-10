"use strict";

// SparkOS Plus entitlement helper.
//
// One place answers "is this user on Plus?" for the server, and describes what
// Plus unlocks so the desktop UI can render the same list. A user with no row
// in public.user_plans, or with a row that is not an active Plus subscription,
// is on the free plan. Nothing a free user can do today is taken away: Plus
// adds extras on top.
//
// Database access goes through the Supabase REST API so the API routes need no
// SDK. Plan rows are written only with SUPABASE_SERVICE_ROLE_KEY.

const PLAN_FREE = "free";
const PLAN_PLUS = "plus";

const PLAN_PRICE = {
  amount: 20,
  currency: "USD",
  interval: "month",
  display: "$20",
  note: "per user / month"
};

// Feature ids are the contract the desktop UI checks before offering a Plus
// extra. Keep them stable; label and description are display copy.
const PLUS_FEATURES = [
  {
    id: "cloud-sync",
    label: "Cloud sync",
    description: "Keep files, notes, and preferences synchronized across your browsers and devices."
  },
  {
    id: "synced-history",
    label: "Synced history",
    description: "Recent files, workspaces, and sessions follow you between machines."
  },
  {
    id: "expanded-storage",
    label: "Expanded storage",
    description: "More room in your cloud storage than the free plan provides."
  },
  {
    id: "hosted-sandbox",
    label: "Hosted sandbox access",
    description: "Run sandboxed Linux sessions on SparkOS servers instead of inside your browser."
  }
];

// Stripe statuses we still treat as paid. Anything else (past_due, unpaid,
// canceled, incomplete_expired) does not grant Plus.
const ACTIVE_STATUSES = new Set(["active", "trialing"]);

const PLAN_COLUMNS = [
  "user_id",
  "plan",
  "stripe_customer_id",
  "stripe_subscription_id",
  "subscription_status",
  "current_period_end",
  "updated_at"
].join(",");

function normalizePlan(value) {
  return value === PLAN_PLUS ? PLAN_PLUS : PLAN_FREE;
}

function subscriptionStatus(row) {
  const value = row && row.subscription_status;
  return typeof value === "string" ? value.toLowerCase() : "";
}

function rowIsActivePlus(row) {
  if (!row || normalizePlan(row.plan) !== PLAN_PLUS) return false;
  const status = subscriptionStatus(row);
  return !status || ACTIVE_STATUSES.has(status);
}

// The single answer the app asks for. `features` carries every Plus extra with
// an `unlocked` flag, so the UI never has to hard-code the plan model.
function entitlementsFor(row, options) {
  const paymentsConfigured = Boolean(options && options.paymentsConfigured);
  const plus = rowIsActivePlus(row);
  return {
    plan: plus ? PLAN_PLUS : PLAN_FREE,
    plus,
    paymentsConfigured,
    price: PLAN_PRICE,
    status: subscriptionStatus(row) || null,
    currentPeriodEnd: (row && row.current_period_end) || null,
    features: PLUS_FEATURES.map(feature => ({ ...feature, unlocked: plus }))
  };
}

function freeEntitlements(options) {
  return entitlementsFor(null, options);
}

// ---------------------------------------------------------------------------
// Supabase access
// ---------------------------------------------------------------------------
function readSupabaseConfig() {
  const url = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const anonKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const validUrl = /^https:\/\/[^/]+$/.test(url);
  return {
    url: validUrl ? url : "",
    anonKey,
    serviceRoleKey,
    configured: validUrl && Boolean(serviceRoleKey || anonKey),
    canWrite: validUrl && Boolean(serviceRoleKey)
  };
}

async function supabaseRequest(path, init) {
  const config = readSupabaseConfig();
  if (!config.url || !config.serviceRoleKey) {
    throw new Error("Plan storage is not configured: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }
  const request = init || {};
  const response = await fetch(config.url + path, {
    ...request,
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: "Bearer " + config.serviceRoleKey,
      "Content-Type": "application/json",
      ...(request.headers || {})
    },
    cache: "no-store"
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Supabase plan storage returned HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Resolves the signed-in Supabase user from the request's bearer token, or null
// when there is no usable session. Own token, own user: no client-supplied id
// is ever trusted.
async function readUserFromRequest(req) {
  const header = String((req && req.headers && req.headers.authorization) || "");
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match) return null;
  const config = readSupabaseConfig();
  const apiKey = config.anonKey || config.serviceRoleKey;
  if (!config.url || !apiKey) return null;
  try {
    const response = await fetch(config.url + "/auth/v1/user", {
      headers: { apikey: apiKey, Authorization: "Bearer " + match[1] },
      cache: "no-store"
    });
    if (!response.ok) return null;
    const user = await response.json();
    if (!user || typeof user.id !== "string") return null;
    return {
      id: user.id,
      email: typeof user.email === "string" ? user.email : null,
      isAnonymous: Boolean(user.is_anonymous)
    };
  } catch (error) {
    console.warn("[SparkOS Plus] Could not verify the session:", error && error.message);
    return null;
  }
}

async function readPlanRow(userId) {
  if (!userId) return null;
  try {
    const rows = await supabaseRequest(
      `/rest/v1/user_plans?user_id=eq.${encodeURIComponent(userId)}&select=${PLAN_COLUMNS}&limit=1`
    );
    return Array.isArray(rows) ? rows[0] || null : null;
  } catch (error) {
    console.warn("[SparkOS Plus] Could not read plan state:", error && error.message);
    return null;
  }
}

// Missing or unreadable plan state means free: an outage must never fail the
// page or hand out Plus by accident.
async function getUserEntitlements(userId, options) {
  const row = await readPlanRow(userId);
  return entitlementsFor(row, options);
}

async function writePlanRow(patch) {
  if (!patch || !patch.user_id) throw new Error("writePlanRow requires a user_id.");
  const body = {
    plan: PLAN_FREE,
    ...patch,
    updated_at: new Date().toISOString()
  };
  const rows = await supabaseRequest(
    `/rest/v1/user_plans?on_conflict=user_id&select=${PLAN_COLUMNS}`,
    {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify(body)
    }
  );
  return Array.isArray(rows) ? rows[0] || null : null;
}

// Subscription events do not always carry the user id, so fall back to the
// Stripe ids stored on the row.
async function findPlanRowByStripe(ids) {
  const filters = [];
  if (ids && ids.subscriptionId) {
    filters.push(`stripe_subscription_id.eq.${encodeURIComponent(ids.subscriptionId)}`);
  }
  if (ids && ids.customerId) {
    filters.push(`stripe_customer_id.eq.${encodeURIComponent(ids.customerId)}`);
  }
  if (!filters.length) return null;
  try {
    const rows = await supabaseRequest(
      `/rest/v1/user_plans?or=(${filters.join(",")})&select=${PLAN_COLUMNS}&limit=1`
    );
    return Array.isArray(rows) ? rows[0] || null : null;
  } catch (error) {
    console.warn("[SparkOS Plus] Could not look up a plan by Stripe id:", error && error.message);
    return null;
  }
}

async function createBillingOrder(userId) {
  if (!userId) throw new Error("createBillingOrder requires a user_id.");
  const rows = await supabaseRequest("/rest/v1/billing_orders?select=order_id,status,created_at", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      user_id: userId,
      product_key: "sparkos_webos",
      plan_key: "plus",
      billing_interval: "month",
      status: "pending_payment",
      payment_method: "manual"
    })
  });
  if (!Array.isArray(rows) || !rows[0] || !rows[0].order_id) {
    throw new Error("Supabase did not return the new order.");
  }
  return rows[0];
}

module.exports = {
  PLAN_FREE,
  PLAN_PLUS,
  PLUS_FEATURES,
  PLAN_PRICE,
  ACTIVE_STATUSES,
  normalizePlan,
  rowIsActivePlus,
  entitlementsFor,
  freeEntitlements,
  readSupabaseConfig,
  readUserFromRequest,
  readPlanRow,
  getUserEntitlements,
  writePlanRow,
  findPlanRowByStripe,
  createBillingOrder
};
