-- Stale guest (anonymous) account retention.
--
-- Supabase Anonymous Sign-Ins create a new auth.users row every time someone
-- chooses "Continue as guest" on the WebOS boot screen. Those rows are real
-- users with no email, no provider, and no credentials, and nothing reuses
-- them, so they accumulate forever. This file removes the ones nobody came
-- back to.
--
-- What is eligible for deletion, and nothing else:
--   * auth.users.is_anonymous IS TRUE
--   * AND (last_sign_in_at IS NULL OR last_sign_in_at < now() - retention)
--
-- Identified accounts (email/password, OAuth, phone) are never eligible: the
-- is_anonymous test comes first, so even an identified account with a NULL
-- last_sign_in_at is left alone. Rows in public.webos_cloud_data and
-- public.chapple_global_messages reference auth.users with ON DELETE CASCADE,
-- so a deleted guest takes its own rows with it and touches no one else's.
--
-- Applying this file does not delete anybody: it only defines a function and
-- schedules it. The actual deletions happen later, from pg_cron.
--
-- Run it in the Supabase SQL Editor (Dashboard -> SQL Editor). See
-- docs/ANONYMOUS-USER-RETENTION.md for the window, how to change it, and how
-- to turn it off.

-- ---------------------------------------------------------------------------
-- 1. The purge function
-- ---------------------------------------------------------------------------
-- p_retention is the window itself; the default is the 30 days WebOS ships
-- with. A floor of 1 day is enforced so a typo cannot wipe guests created
-- moments ago.
create or replace function public.purge_stale_anonymous_users(
  p_retention interval default interval '30 days'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  if p_retention is null or p_retention < interval '1 day' then
    raise exception
      'purge_stale_anonymous_users: retention must be at least 1 day, got %',
      p_retention;
  end if;

  delete from auth.users u
  where u.is_anonymous is true
    and (
      u.last_sign_in_at is null
      or u.last_sign_in_at < now() - p_retention
    );

  get diagnostics v_deleted = row_count;

  raise log
    'purge_stale_anonymous_users: deleted % stale anonymous user(s) older than %',
    v_deleted, p_retention;

  return v_deleted;
end;
$$;

comment on function public.purge_stale_anonymous_users(interval) is
  'Deletes auth.users rows that are anonymous guests (is_anonymous IS TRUE) whose last_sign_in_at is NULL or older than the retention interval (default 30 days). Identified accounts are never deleted. Scheduled daily by pg_cron as job purge-stale-anonymous-users.';

-- Only the owner and the server-side service role may call this; it deletes
-- accounts, so it must not be reachable by guests or signed-in app users.
-- Revoking from PUBLIC also drops the default EXECUTE grant that every role,
-- including anon and authenticated, inherits.
revoke all on function public.purge_stale_anonymous_users(interval) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.purge_stale_anonymous_users(interval) to service_role';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 2. Daily schedule with pg_cron
-- ---------------------------------------------------------------------------
-- Safe to run twice (and safe to re-run this whole file): an existing job with
-- the same name is unscheduled first, so no duplicate job is ever created.
--
-- The job runs as its creator (the postgres role in the SQL Editor) and the
-- function is SECURITY DEFINER, so it can still delete auth.users rows.
--
-- Change the time by editing the cron expression below ('17 3 * * *' = 03:17
-- UTC daily) and re-running this block. Change the window by editing the
-- interval passed to the function call here (and/or the function default).
do $$
declare
  v_job_name constant text := 'purge-stale-anonymous-users';
  v_command constant text :=
    'select public.purge_stale_anonymous_users(interval ''30 days'');';
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise exception
      'pg_cron is not enabled on this database. Enable it in Dashboard -> Database -> Extensions -> pg_cron, then re-run this block. The function public.purge_stale_anonymous_users(interval) was created successfully and is not yet scheduled.';
  end if;

  -- cron.unschedule-if-exists: drop any previous copy before scheduling again.
  if exists (select 1 from cron.job where jobname = v_job_name) then
    perform cron.unschedule(v_job_name);
  end if;

  perform cron.schedule(v_job_name, '17 3 * * *', v_command);
end
$$;

-- ---------------------------------------------------------------------------
-- 3. Verifying and disabling (read-only unless you run the unschedule)
-- ---------------------------------------------------------------------------
-- Confirm the job exists and is active:
--   select jobid, jobname, schedule, command, active
--   from cron.job where jobname = 'purge-stale-anonymous-users';
--
-- See what the next run would delete, without deleting anything:
--   select count(*) as would_delete
--   from auth.users u
--   where u.is_anonymous is true
--     and (u.last_sign_in_at is null or u.last_sign_in_at < now() - interval '30 days');
--
-- Inspect past runs:
--   select jobid, status, return_message, start_time
--   from cron.job_run_details
--   where jobid = (select jobid from cron.job where jobname = 'purge-stale-anonymous-users')
--   order by start_time desc limit 20;
--
-- Disable the cleanup (the function stays, nothing is deleted):
--   select cron.unschedule('purge-stale-anonymous-users');
