# Anonymous guest account retention

WebOS's login screen has a **Continue as guest** button that calls Supabase
Anonymous Sign-Ins. Every press creates a brand new `auth.users` row with
`is_anonymous = true`, a `NULL` email, and no provider. Guest sessions are never
reused, and signing up later does not convert the guest row, so without cleanup
these rows grow with every guest visit — at WebOS's scale, forever.

`supabase/migrations/20261208201500_anonymous_user_retention.sql` adds a daily
cleanup for them. Applying the file deletes no one; it defines a function and
schedules it.

## What it deletes

Only rows that are **both**:

1. `auth.users.is_anonymous IS TRUE` — Supabase guest accounts only, and
2. `last_sign_in_at IS NULL`, or `last_sign_in_at` older than the retention
   window (30 days).

Identified accounts (email/password, OAuth, phone) are never eligible, even if
their `last_sign_in_at` is somehow `NULL`. Each guest's own rows in
`public.webos_cloud_data` and `public.chapple_global_messages` reference
`auth.users` with `ON DELETE CASCADE`, so they go with the guest and no other
user's data is touched.

A guest who opens WebOS again during the window has `last_sign_in_at` refreshed
and stays. A guest who never returns is cleaned up on the next daily run after
their window expires.

The function is `public.purge_stale_anonymous_users(interval)`. It returns the
number of rows it deleted, refuses any window shorter than one day, and is only
executable by the database owner and `service_role` — `anon` and `authenticated`
cannot call it.

## The 30-day window

30 days is the default, in two places in the migration:

- the function default: `p_retention interval default interval '30 days'`
- the scheduled call: `public.purge_stale_anonymous_users(interval '30 days')`

The job `purge-stale-anonymous-users` runs daily at **03:17 UTC**.

## Changing the window or the schedule

Re-run the scheduling block at the bottom of the migration after editing it
(it unschedules the old job first, so it is safe to run repeatedly). To change
the window without editing the file, reschedule the job directly:

```sql
select cron.unschedule('purge-stale-anonymous-users');
select cron.schedule(
  'purge-stale-anonymous-users',
  '17 3 * * *',                                            -- daily, 03:17 UTC
  $$select public.purge_stale_anonymous_users(interval '14 days');$$
);
```

To change the whole-database default (used when the function is called with no
argument), recreate it with a different default:

```sql
create or replace function public.purge_stale_anonymous_users(
  p_retention interval default interval '14 days'
) -- ...same body as the migration...
```

To change the time of day, edit the cron expression (`17 3 * * *` is
minute 17, hour 3) and re-run the scheduling block.

## Disabling it

Unschedule the job — this stops all future deletions and keeps the function, the
migration history, and every account:

```sql
select cron.unschedule('purge-stale-anonymous-users');
```

Confirm it is gone:

```sql
select jobid, jobname, schedule, active
from cron.job where jobname = 'purge-stale-anonymous-users';
```

To remove the function as well:

```sql
drop function if exists public.purge_stale_anonymous_users(interval);
```

## Checking on it

```sql
-- What the next run would delete, without deleting anything
select count(*) as would_delete
from auth.users u
where u.is_anonymous is true
  and (u.last_sign_in_at is null or u.last_sign_in_at < now() - interval '30 days');

-- Job definition
select jobid, jobname, schedule, command, active
from cron.job where jobname = 'purge-stale-anonymous-users';

-- Recent runs
select jobid, status, return_message, start_time
from cron.job_run_details
where jobid = (select jobid from cron.job where jobname = 'purge-stale-anonymous-users')
order by start_time desc
limit 20;
```

## Prerequisites

- pg_cron must be enabled on the project: Supabase Dashboard → Database →
  Extensions → `pg_cron`. The migration raises a clear error at the scheduling
  step if it is missing (the purge function is still created).
- Run the file in the SQL Editor as the project owner (the default). It needs
  write access to `auth.users`.
