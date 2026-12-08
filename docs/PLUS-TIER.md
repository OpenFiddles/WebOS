# SparkOS Plus

Plus is SparkOS's first paid tier: **$20 per user / month**, a Stripe
subscription. Personal stays free, and Plus only adds extras — nothing a free
user can do today is taken away. Teams, Education, and Enterprise are still
proposals and are not part of this work.

This document covers the plan model, the environment variables, creating the
Stripe product, the webhook to register, testing with the Stripe CLI, and how to
turn checkout off again.

## Plan model

| Plan | How a user gets it |
| --- | --- |
| `free` | Default. Also what a user has when no `public.user_plans` row exists. |
| `plus` | An active or trialing Stripe subscription (`active`, `trialing`). |

State lives in `public.user_plans` (one row per user, `supabase/migrations/20261208120000_plus_tier.sql`):

| Column | Meaning |
| --- | --- |
| `user_id` | Primary key, references `auth.users(id)` with `on delete cascade`. |
| `plan` | `free` or `plus` — the value the app reads. |
| `stripe_customer_id` | Stripe customer behind the subscription. |
| `stripe_subscription_id` | Stripe subscription. |
| `subscription_status` | Raw Stripe status (`active`, `trialing`, `past_due`, `canceled`, …), kept for support. |
| `current_period_end` | End of the paid period, from Stripe. |
| `created_at`, `updated_at` | Bookkeeping. |

Rows are written only by the server with the service role; signed-in users can
read their own row and nothing else (RLS). The migration is idempotent — every
statement is safe to run twice. It is **not** applied automatically: run it in
the Supabase SQL Editor when you are ready to use the tier.

Entitlement rules, in one place — `lib/plus.js`:

- `normalizePlan`, `rowIsActivePlus`, `entitlementsFor(row)`, `freeEntitlements()`.
- `PLUS_FEATURES` is the list of extras: **cloud sync**, **synced history**,
  **expanded storage**, **hosted sandbox access**. Each is returned with an
  `unlocked` flag so the UI never hard-codes the plan model.
- A missing or unreadable plan row means `free`. An outage never grants Plus and
  never blocks the page.
- `ACTIVE_STATUSES` (`active`, `trialing`) is the only place to change what
  counts as paid — for example to keep `past_due` users subscribed during a
  card retry.

### How the app checks it

- `GET /api/plus/entitlements` (`api/plus/entitlements.js`) resolves the
  Supabase user from the request's bearer token and returns
  `{ plan, plus, features, paymentsConfigured, ... }`. No session is answered
  with the free plan, not an error.
- `react-front/src/plus/plusClient.ts` calls that route with the desktop's
  existing session. `react-front/src/settings/PlusSettings.tsx` renders the Plus
  card in **Settings → Plus plan**.
- Nothing is hard-blocked yet. When a Plus-only feature ships, check
  `entitlements.features.find(f => f.id === "cloud-sync")?.unlocked` and hide or
  label the extra; keep the free path working.

## Environment variables

Set these in the Vercel project (Production and/or Preview) and in `.env` for
local work. `.env` is not committed.

| Variable | Required for | Notes |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | Checkout + webhook | `sk_test_…` first, `sk_live_…` only when you mean it. Never exposed to the browser. |
| `STRIPE_PRICE_PLUS_MONTHLY` | Checkout | The recurring monthly Plus price id (`price_…`). |
| `STRIPE_WEBHOOK_SECRET` | Webhook | Signing secret (`whsec_…`) of the endpoint below. Checkout works without it; plan updates do not. |
| `SUPABASE_URL` | Entitlements, webhook | Already configured for the deployment. |
| `SUPABASE_SERVICE_ROLE_KEY` | Plan storage | Server-only. Needed so the webhook can write `user_plans` past RLS. Never ship it to the browser. |
| `SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_ANON_KEY` | Session verification | Already configured (`/api/cloud/config`). |
| `SPARKOS_SITE_URL` | Optional | Public origin for Stripe's success/cancel return, e.g. `https://sparkos-xistu.vercel.app`. Defaults to the request host. |

If `STRIPE_SECRET_KEY` or `STRIPE_PRICE_PLUS_MONTHLY` is missing, checkout
answers **503 `PAYMENTS_NOT_CONFIGURED`** with a readable message and the site
keeps working. If `STRIPE_SECRET_KEY` or `STRIPE_WEBHOOK_SECRET` is missing, the
webhook does the same and changes no plan state.

## Creating the Stripe product and price

Do this in **test mode** first.

1. Stripe Dashboard → **Product catalog → Add product**.
2. Name: `SparkOS Plus`. Description: `Cloud sync, synced history, expanded storage, and hosted sandbox access.`
3. Pricing: **Recurring**, **Monthly**, **$20 USD** per unit. Leave "usage based" off.
4. Save, then copy the price id (`price_…`) into `STRIPE_PRICE_PLUS_MONTHLY`.

The price id is the only price the app knows; changing the amount later means
creating a new price and updating that variable (existing subscribers keep the
old price until you migrate them).

## Registering the webhook

Stripe Dashboard → **Developers → Webhooks → Add endpoint**:

- URL: `https://sparkos-xistu.vercel.app/api/plus/webhook`
- Events:
  - `checkout.session.completed`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`
- Copy the endpoint's **Signing secret** into `STRIPE_WEBHOOK_SECRET`.

What the route does (`api/plus/webhook.js`):

| Event | Effect |
| --- | --- |
| `checkout.session.completed` | Reads the new subscription from Stripe and sets `plus` when it is `active`/`trialing`. |
| `customer.subscription.updated` | Mirrors the subscription status and `current_period_end`. Statuses outside `ACTIVE_STATUSES` go back to `free`. |
| `customer.subscription.deleted` | Plan `free`, status `canceled`. The row and Stripe ids are kept for support. |

The signature is verified against the raw body with HMAC-SHA256 and a five
minute timestamp tolerance; an invalid signature is rejected with 400. Any other
event type is acknowledged and ignored. Failures return 5xx so Stripe retries.

## Testing with the Stripe CLI

The API routes are Vercel functions, so run them through Vercel (`npx vercel dev`)
rather than the Vite dev server, or test against a deployment preview.

```bash
stripe login
stripe listen --forward-to localhost:3000/api/plus/webhook
# copy the whsec_… it prints into STRIPE_WEBHOOK_SECRET, restart vercel dev
```

Then in the desktop app: Settings → Plus plan → Upgrade. Pay with the test card
`4242 4242 4242 4242`, any future expiry, any CVC. `stripe listen` shows the
events and the card should read "Plus active".

Cancel and re-add the subscription from the Stripe dashboard's test clock or
customer page to see `customer.subscription.updated` / `deleted` move the plan
back to `free`.

`stripe trigger checkout.session.completed` alone will not grant Plus: the
generated session has no `client_reference_id`/`metadata.user_id` matching a
user, so the webhook answers `handled: false`. Use a real test-mode checkout.

Useful checks:

```bash
# what the server thinks of a real session
curl -H "Authorization: Bearer <supabase access token>" \
  https://sparkos-xistu.vercel.app/api/plus/entitlements

# payments not configured yet?
curl -i -X POST https://sparkos-xistu.vercel.app/api/plus/checkout
```

## Turning checkout off

Any one of these closes checkout immediately; the site keeps working and the
Plus button explains that checkout is closed:

1. Remove (or blank) `STRIPE_PRICE_PLUS_MONTHLY` — checkout returns 503, plan
   updates keep arriving.
2. Remove (or blank) `STRIPE_SECRET_KEY` — checkout and webhooks both return 503.
3. Delete or disable the webhook endpoint in Stripe, then remove
   `STRIPE_WEBHOOK_SECRET`.

Subscription data is never deleted by turning checkout off. Existing Plus users
keep their plan until a Stripe subscription event says otherwise; to end a
subscription, cancel it in Stripe (or update the row with the service role) —
do not delete user rows.

To roll the feature back entirely, stop sending traffic to the new routes and
leave `public.user_plans` in place; it is inert until something reads it.

## What is not here yet

- No customer portal route (`Manage subscription`), so cancellations happen in
  Stripe. That needs a `/api/plus/portal` route creating a billing portal
  session when you want self-serve management.
- No enforcement behind the four extras: the plan model and the unlock flags
  exist, but cloud sync, history sync, storage quotas, and hosted sandboxes still
  behave exactly as they do on the free plan.
- No trial, coupon, or annual price configuration.
