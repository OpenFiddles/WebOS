create or replace function public.sparkos_reserve_vercel_sandbox_session(p_user_id uuid, p_session_id uuid)
returns table (allowed boolean, reason text, session_id uuid)
language plpgsql security invoker set search_path = ''
as $$
declare
  v_enabled boolean;
  v_tier text;
  v_month_start timestamptz := date_trunc('month', now());
  v_pool_runtime bigint;
  v_pool_starts bigint;
  v_pool_active bigint;
begin
  if p_user_id is null or p_session_id is null then
    return query select false, 'Missing account or session identifier.', null::uuid; return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sparkos-vercel-sandbox-pool', 0));
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select e.access_tier into v_tier from private.account_entitlements e
  where e.user_id = p_user_id and e.entitlement_key = 'cloud_compute'
    and e.status = 'active' and (e.expires_at is null or e.expires_at > now())
  order by e.granted_at desc limit 1;
  if coalesce(v_tier, '') <> 'owner_free' then
    return query select false, 'Vercel Sandbox is reserved for internal owner testing, not customer compute.', null::uuid; return;
  end if;
  select c.enabled into v_enabled from private.cloud_compute_control c where c.singleton = true;
  if coalesce(v_enabled, false) is not true then
    return query select false, 'Cloud Compute is temporarily disabled.', null::uuid; return;
  end if;
  select count(*)::bigint into v_pool_active from private.cloud_compute_sessions s
  where s.provider = 'vercel_sandbox' and s.status in ('pending', 'running')
    and s.ended_at is null and s.started_at > now() - interval '20 minutes';
  if v_pool_active >= 8 then
    return query select false, 'The internal sandbox pool is currently at capacity.', null::uuid; return;
  end if;
  select count(*)::bigint into v_pool_starts from private.cloud_compute_sessions s
  where s.provider = 'vercel_sandbox' and s.started_at >= v_month_start
    and s.status in ('running', 'finished', 'stopped');
  if v_pool_starts >= 4000 then
    return query select false, 'The monthly Vercel Sandbox creation reserve has been reached.', null::uuid; return;
  end if;
  select coalesce(sum(greatest(0, extract(epoch from (
    least(coalesce(s.ended_at, now()), s.started_at + interval '20 minutes', now())
    - greatest(s.started_at, v_month_start)
  )))::bigint), 0)::bigint into v_pool_runtime
  from private.cloud_compute_sessions s
  where s.provider = 'vercel_sandbox' and s.started_at < now()
    and coalesce(s.ended_at, s.started_at + interval '20 minutes') > v_month_start
    and s.status in ('running', 'finished', 'stopped');
  if v_pool_runtime >= 14400 then
    return query select false, 'The internal Vercel Sandbox monthly reserve has been reached.', null::uuid; return;
  end if;
  insert into private.cloud_compute_sessions (id, user_id, instance_id, provider, status)
  values (p_session_id, p_user_id, 'vercel-pending:' || p_session_id::text, 'vercel_sandbox', 'pending');
  return query select true, null::text, p_session_id;
end;
$$;
revoke all on function public.sparkos_reserve_vercel_sandbox_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.sparkos_reserve_vercel_sandbox_session(uuid, uuid) to service_role;

create or replace function public.sparkos_update_vercel_sandbox_session(
  p_session_id uuid, p_user_id uuid, p_resource_name text, p_provider_session_id text,
  p_command_id text, p_status text, p_exit_code integer, p_output text, p_end boolean
)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare v_enabled boolean;
begin
  if p_status not in ('pending', 'running', 'finished', 'stopped', 'failed') then return false; end if;
  if p_status = 'running' then
    select c.enabled into v_enabled from private.cloud_compute_control c where c.singleton = true;
    if coalesce(v_enabled, false) is not true then return false; end if;
    if not exists (
      select 1 from private.account_entitlements e
      where e.user_id = p_user_id and e.entitlement_key = 'cloud_compute'
        and e.access_tier = 'owner_free' and e.status = 'active'
        and (e.expires_at is null or e.expires_at > now())
    ) then return false; end if;
  end if;
  update private.cloud_compute_sessions s
  set instance_id = coalesce(nullif(p_resource_name, ''), s.instance_id),
      provider_resource_id = coalesce(nullif(p_resource_name, ''), s.provider_resource_id),
      provider_session_id = coalesce(nullif(p_provider_session_id, ''), s.provider_session_id),
      command_id = coalesce(nullif(p_command_id, ''), s.command_id),
      status = p_status, exit_code = coalesce(p_exit_code, s.exit_code),
      output = case when p_output is null then s.output else left(p_output, 16000) end,
      ended_at = case when p_end then coalesce(s.ended_at, now()) else s.ended_at end
  where s.id = p_session_id and s.user_id = p_user_id and s.provider = 'vercel_sandbox';
  return found;
end;
$$;
revoke all on function public.sparkos_update_vercel_sandbox_session(uuid, uuid, text, text, text, text, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.sparkos_update_vercel_sandbox_session(uuid, uuid, text, text, text, text, integer, text, boolean) to service_role;

create or replace function public.sparkos_list_active_vercel_sandbox_sessions()
returns table (id uuid, user_id uuid, provider_resource_id text, command_id text)
language sql stable security invoker set search_path = ''
as $$
  select s.id, s.user_id, s.provider_resource_id, s.command_id
  from private.cloud_compute_sessions s
  where s.provider = 'vercel_sandbox' and s.status in ('pending', 'running')
    and s.ended_at is null and s.started_at > now() - interval '20 minutes';
$$;
revoke all on function public.sparkos_list_active_vercel_sandbox_sessions() from public, anon, authenticated;
grant execute on function public.sparkos_list_active_vercel_sandbox_sessions() to service_role;

create or replace function public.sparkos_get_vercel_sandbox_pool_usage()
returns table (period_start timestamptz, runtime_seconds bigint, startup_count bigint, active_sessions bigint)
language sql stable security invoker set search_path = ''
as $$
  with bounds as (
    select date_trunc('month', now()) as month_start,
      date_trunc('month', now()) + interval '1 month' as next_month, now() as current_time
  )
  select bounds.month_start,
    coalesce((
      select sum(greatest(0, extract(epoch from (
        least(coalesce(s.ended_at, s.started_at + interval '20 minutes'),
              s.started_at + interval '20 minutes', bounds.current_time)
        - greatest(s.started_at, bounds.month_start)
      )))::bigint)
      from private.cloud_compute_sessions s
      where s.provider = 'vercel_sandbox' and s.started_at < bounds.current_time
        and coalesce(s.ended_at, s.started_at + interval '20 minutes') > bounds.month_start
        and s.status in ('running', 'finished', 'stopped')
    ), 0)::bigint,
    (select count(*)::bigint from private.cloud_compute_sessions s
      where s.provider = 'vercel_sandbox' and s.started_at >= bounds.month_start
        and s.started_at < bounds.next_month and s.status in ('running', 'finished', 'stopped')),
    (select count(*)::bigint from private.cloud_compute_sessions s
      where s.provider = 'vercel_sandbox' and s.ended_at is null
        and s.status in ('pending', 'running')
        and s.started_at > bounds.current_time - interval '20 minutes')
  from bounds;
$$;
revoke all on function public.sparkos_get_vercel_sandbox_pool_usage() from public, anon, authenticated;
grant execute on function public.sparkos_get_vercel_sandbox_pool_usage() to service_role;

create or replace function public.sparkos_get_cloud_compute_usage(p_user_id uuid)
returns table (period_start timestamptz, runtime_seconds bigint, startup_count bigint, active_sessions bigint)
language sql stable security invoker set search_path = ''
as $$
  with bounds as (
    select date_trunc('month', now()) as month_start,
      date_trunc('month', now()) + interval '1 month' as next_month, now() as current_time
  )
  select bounds.month_start,
    coalesce((
      select sum(greatest(0, extract(epoch from (
        least(coalesce(s.ended_at, s.started_at + interval '20 minutes'),
              s.started_at + interval '20 minutes', bounds.current_time)
        - greatest(s.started_at, bounds.month_start)
      )))::bigint)
      from private.cloud_compute_sessions s
      where s.user_id = p_user_id and s.started_at < bounds.current_time
        and coalesce(s.ended_at, s.started_at + interval '20 minutes') > bounds.month_start
        and s.status in ('running', 'finished', 'stopped')
    ), 0)::bigint,
    (select count(*)::bigint from private.cloud_compute_sessions s
      where s.user_id = p_user_id and s.started_at >= bounds.month_start
        and s.started_at < bounds.next_month and s.status in ('running', 'finished', 'stopped')),
    (select count(*)::bigint from private.cloud_compute_sessions s
      where s.user_id = p_user_id and s.ended_at is null
        and s.status in ('pending', 'running')
        and s.started_at > bounds.current_time - interval '20 minutes')
  from bounds;
$$;
revoke all on function public.sparkos_get_cloud_compute_usage(uuid) from public, anon, authenticated;
grant execute on function public.sparkos_get_cloud_compute_usage(uuid) to service_role;