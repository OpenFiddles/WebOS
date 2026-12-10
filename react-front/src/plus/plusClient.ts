import { createClient, SupabaseClient } from "@supabase/supabase-js";

// Client side of the Plus entitlement helper. The server (lib/plus.js, exposed
// at /api/plus/entitlements) is the only authority on whether Plus is on; this
// module just asks it with the user's own Supabase session.

export type PlusFeature = {
  id: string;
  label: string;
  description: string;
  unlocked: boolean;
};

export type PlusPrice = {
  amount: number;
  currency: string;
  interval: string;
  display: string;
  note?: string;
};

export type PlusEntitlements = {
  plan: "free" | "plus";
  plus: boolean;
  signedIn: boolean;
  paymentsConfigured: boolean;
  status: string | null;
  currentPeriodEnd: string | null;
  price: PlusPrice;
  features: PlusFeature[];
};

export type CheckoutResult = { ok: boolean; url?: string; message?: string; code?: string };

type CloudConfig = { configured?: boolean; url?: string; anonKey?: string };
type EntitlementsPayload = Partial<PlusEntitlements> & { ok?: boolean; signedIn?: boolean };

export const FALLBACK_PRICE: PlusPrice = {
  amount: 20,
  currency: "USD",
  interval: "month",
  display: "$20",
  note: "per user / month"
};

// Display copy used only when the entitlements endpoint cannot be reached, so
// the card still explains Plus. It never grants anything.
export const FALLBACK_FEATURES: PlusFeature[] = [
  { id: "cloud-sync", label: "Cloud sync", description: "Keep files, notes, and preferences synchronized across your browsers and devices.", unlocked: false },
  { id: "synced-history", label: "Synced history", description: "Recent files, workspaces, and sessions follow you between machines.", unlocked: false },
  { id: "expanded-storage", label: "Expanded storage", description: "More room in your cloud storage than the free plan provides.", unlocked: false },
  { id: "hosted-sandbox", label: "Hosted sandbox access", description: "Run sandboxed Linux sessions on SparkOS servers instead of inside your browser.", unlocked: false }
];

let cachedClient: SupabaseClient | null = null;

// Reads the same persisted session the desktop already created. It neither
// refreshes tokens nor parses the URL, so it cannot interfere with the boot
// sign-in flow.
async function sessionClient(): Promise<SupabaseClient | null> {
  if (cachedClient) return cachedClient;
  try {
    const response = await fetch("/api/cloud/config", { cache: "no-store" });
    if (!response.ok) return null;
    const config = (await response.json()) as CloudConfig;
    if (!config.configured || !config.url || !config.anonKey) return null;
    cachedClient = createClient(config.url, config.anonKey, {
      auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false }
    });
    return cachedClient;
  } catch {
    return null;
  }
}

export async function readAccessToken(): Promise<string | null> {
  const client = await sessionClient();
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    return data.session?.access_token || null;
  } catch {
    return null;
  }
}

function normalize(payload: EntitlementsPayload | null): PlusEntitlements | null {
  if (!payload || (payload.plan !== "free" && payload.plan !== "plus")) return null;
  return {
    plan: payload.plan,
    plus: Boolean(payload.plus),
    signedIn: Boolean(payload.signedIn),
    paymentsConfigured: Boolean(payload.paymentsConfigured),
    status: payload.status || null,
    currentPeriodEnd: payload.currentPeriodEnd || null,
    price: payload.price || FALLBACK_PRICE,
    features: Array.isArray(payload.features) && payload.features.length ? payload.features : FALLBACK_FEATURES
  };
}

export async function fetchPlusEntitlements(): Promise<PlusEntitlements | null> {
  const token = await readAccessToken();
  try {
    const response = await fetch("/api/plus/entitlements", {
      cache: "no-store",
      headers: token ? { Authorization: "Bearer " + token } : undefined
    });
    if (!response.ok) return null;
    return normalize((await response.json()) as EntitlementsPayload);
  } catch {
    return null;
  }
}

export async function startPlusCheckout(): Promise<CheckoutResult> {
  const token = await readAccessToken();
  try {
    const response = await fetch("/api/plus/checkout", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {})
      },
      body: "{}"
    });
    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; url?: string; message?: string; code?: string }
      | null;
    if (response.ok && payload?.url) return { ok: true, url: payload.url };
    return {
      ok: false,
      message: payload?.message || "Checkout is unavailable right now. No payment has been taken.",
      code: payload?.code
    };
  } catch {
    return { ok: false, message: "Checkout is unavailable right now. Check your connection and try again." };
  }
}

export type PlusOrderRequestResult = {
  ok: boolean;
  orderId?: string;
  message?: string;
};

export async function createPlusOrderRequest(): Promise<PlusOrderRequestResult> {
  const token = await readAccessToken();
  if (!token) return { ok: false, message: "Sign in to your SparkOS account first." };
  try {
    const response = await fetch("/api/plus/order", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token
      },
      body: "{}"
    });
    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; orderId?: string; message?: string }
      | null;
    if (response.ok && payload?.ok && payload.orderId) {
      return { ok: true, orderId: payload.orderId, message: payload.message };
    }
    return { ok: false, message: payload?.message || "Could not create an order request." };
  } catch {
    return { ok: false, message: "Could not reach the order service. Check your connection." };
  }
}
