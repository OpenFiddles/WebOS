-- SparkOS Plus: per-user plan state for the first paid tier.
--
-- One row per user in its own table, so the free tier keeps working untouched:
-- a user without a row is simply on the free plan. Rows are written only by the
-- server (the Stripe webhook, through lib/plus.js) using the service role.
-- Signed-in users may read their own row and nothing else.
--
-- Applying this file does not charge anybody and does not change any existing
-- table: it only stores plan state. Checkout stays closed until the Stripe
-- environment variables exist (see docs/PLUS-TIER.md).
--
-- Safe to run twice: every statement is idempotent.
--
-- Run it in the Supabase SQL Editor (Dashboard -> SQL Editor). Do not apply it
-- to a database owner you have not been asked to touch.

-- ---------------------------------------------------------------------------
-- 1. The plan table
-- ---------------------------------------------------------------------------
create table if not exists public.user_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'free',
  stripe_customer_id text,
  stripe_subscription_id text,
  subscription_status text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Bring an older or partially created version of the table up to date. These
-- are no-ops when the create above just made the table.
alter table public.user_plans add column if not exists plan text not null default 'free';
alter table public.user_plans add column if not exists stripe_customer_id text;
alter table public.user_plans add column if not exists stripe_subscription_id text;
alter table public.user_plans add column if not exists subscription_status text;
alter table public.user_plans add column if not exists current_period_end timestamptz;
alter table public.user_plans add column if not exists created_at timestamptz not null default now();
alter table public.user_plans add column if not exists updated_at timestamptz not null default now();

-- Only 'free' and 'plus' exist. Any other value is a bug, not a plan.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.user_plans'::regclass
      and conname = 'user_plans_plan_check'
  ) then
    alter table public.user_plans
      add constraint user_plans_plan_check check (plan in ('free', 'plus'));
  end if;
end
$$;

-- The webhook looks rows up by Stripe ids when a subscription event does not
-- carry the user id. Not unique: a customer or subscription id is never
-- assigned to two users, but a plain index keeps a bad write from failing the
-- webhook with a constraint error.
create index if not exists user_plans_stripe_customer_id_idx
  on public.user_plans (stripe_customer_id);
create index if not exists user_plans_stripe_subscription_id_idx
  on public.user_plans (stripe_subscription_id);

comment on table public.user_plans is
  'One row per SparkOS user with their plan (free or plus) and the Stripe identifiers behind it. Written only by the server with the service role; users can read their own row.';
comment on column public.user_plans.plan is
  'Effective plan used for entitlements: free or plus.';
comment on column public.user_plans.subscription_status is
  'Raw Stripe subscription status (active, trialing, past_due, canceled, ...), kept for support.';

-- ---------------------------------------------------------------------------
-- 2. Row Level Security
-- ---------------------------------------------------------------------------
-- Reads belong to the user; writes belong to the server. The service role
-- bypasses RLS, so the webhook can still upsert rows.
alter table public.user_plans enable row level security;

drop policy if exists "Users can read their own plan" on public.user_plans;
create policy "Users can read their own plan"
  on public.user_plans for select to authenticated
  using (auth.uid() = user_id);

revoke insert, update, delete on public.user_plans from anon;
revoke insert, update, delete on public.user_plans from authenticated;
grant select on public.user_plans to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Verifying (read-only)
-- ---------------------------------------------------------------------------
-- Confirm the shape:
--   select column_name, data_type, is_nullable
--   from information_schema.columns
--   where table_schema = 'public' and table_name = 'user_plans'
--   order by ordinal_position;
--
-- Confirm RLS is on and only the read policy exists:
--   select relrowsecurity from pg_class where oid = 'public.user_plans'::regclass;
--   select polname, cmd from pg_policies where tablename = 'user_plans';
--
-- See who is on Plus (no writes):
--   select user_id, plan, subscription_status, current_period_end
--   from public.user_plans where plan = 'plus';
