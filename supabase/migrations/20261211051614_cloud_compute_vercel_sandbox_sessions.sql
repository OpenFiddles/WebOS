alter table private.cloud_compute_sessions
  add column if not exists provider text not null default 'google_compute',
  add column if not exists provider_resource_id text,
  add column if not exists provider_session_id text,
  add column if not exists command_id text,
  add column if not exists status text not null default 'running',
  add column if not exists exit_code integer,
  add column if not exists output text;
update private.cloud_compute_sessions
set status = case when ended_at is null then 'running' else 'finished' end
where status is null or status = '';
create index if not exists cloud_compute_sessions_provider_started_idx
  on private.cloud_compute_sessions (provider, started_at desc);
create index if not exists cloud_compute_sessions_provider_active_idx
  on private.cloud_compute_sessions (provider, status)
  where ended_at is null;
create or replace function public.sparkos_reserve_vercel_sandbox_session(p_user_id uuid, p_session_id uuid)
returns table (allowed boolean, reason text, session_id uuid)
language plpgsql security invoker set search_path = ''
as $$
declare
  v_enabled boolean;
  v_tier text;
  v_month_start timestamptz := date_trunc('month', now());
  v_user_runtime bigint;
  v_pool_runtime bigint;
  v_user_starts bigint;
  v_user_active bigint;
  v_pool_active bigint;
begin
  if p_user_id is null or p_session_id is null then
    return query select false, 'Missing account or session identifier.', null::uuid;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select c.enabled into v_enabled from private.cloud_compute_control c where c.singleton = true;
  if coalesce(v_enabled, false) is not true then
    return query select false, 'Cloud Compute is temporarily disabled.', null::uuid;
    return;
  end if;
  select e.access_tier into v_tier
  from private.account_entitlements e
  where e.user_id = p_user_id and e.entitlement_key = 'cloud_compute'
    and e.status = 'active' and (e.expires_at is null or e.expires_at > now())
  order by e.granted_at desc limit 1;
  if coalesce(v_tier, 'free') <> 'free' then
    return query select false, 'Vercel Sandbox is reserved for the Free compute tier.', null::uuid;
    return;
  end if;
  select count(*)::bigint into v_user_active from private.cloud_compute_sessions s
  where s.user_id = p_user_id and s.provider = 'vercel_sandbox'
    and s.status in ('pending', 'running') and s.ended_at is null;
  if v_user_active >= 1 then
    return query select false, 'Only one Free sandbox can run at a time.', null::uuid;
    return;
  end if;
  select count(*)::bigint into v_user_starts from private.cloud_compute_sessions s
  where s.user_id = p_user_id and s.provider = 'vercel_sandbox'
    and s.started_at >= v_month_start and s.started_at < v_month_start + interval '1 month'
    and s.status in ('running', 'finished', 'stopped');
  if v_user_starts >= 2 then
    return query select false, 'The Free plan includes two sandbox starts per month.', null::uuid;
    return;
  end if;
  select coalesce(sum(greatest(0, extract(epoch from (
    least(coalesce(s.ended_at, now()), now()) - greatest(s.started_at, v_month_start)
  )))::bigint), 0)::bigint into v_user_runtime
  from private.cloud_compute_sessions s
  where s.user_id = p_user_id and s.provider = 'vercel_sandbox'
    and s.started_at < now() and coalesce(s.ended_at, now()) > v_month_start
    and s.status in ('running', 'finished', 'stopped');
  if v_user_runtime >= 1200 then
    return query select false, 'The Free plan includes 20 minutes of sandbox runtime per month.', null::uuid;
    return;
  end if;
  select coalesce(sum(greatest(0, extract(epoch from (
    least(coalesce(s.ended_at, now()), now()) - greatest(s.started_at, v_month_start)
  )))::bigint), 0)::bigint into v_pool_runtime
  from private.cloud_compute_sessions s
  where s.provider = 'vercel_sandbox' and s.started_at < now()
    and coalesce(s.ended_at, now()) > v_month_start
    and s.status in ('running', 'finished', 'stopped');
  if v_pool_runtime >= 14400 then
    return query select false, 'SparkOS has reached its monthly Vercel free-compute reserve.', null::uuid;
    return;
  end if;
  select count(*)::bigint into v_pool_active from private.cloud_compute_sessions s
  where s.provider = 'vercel_sandbox' and s.status in ('pending', 'running') and s.ended_at is null;
  if v_pool_active >= 8 then
    return query select false, 'The shared free-compute pool is currently at capacity.', null::uuid;
    return;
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
begin
  if p_status not in ('pending', 'running', 'finished', 'stopped', 'failed') then return false; end if;
  update private.cloud_compute_sessions s
  set instance_id = coalesce(nullif(p_resource_name, ''), s.instance_id),
      provider_resource_id = coalesce(nullif(p_resource_name, ''), s.provider_resource_id),
      provider_session_id = coalesce(nullif(p_provider_session_id, ''), s.provider_session_id),
      command_id = coalesce(nullif(p_command_id, ''), s.command_id),
      status = p_status, exit_code = coalesce(p_exit_code, s.exit_code),
      output = case when p_output is null then s.output else left(p_output, 16000) end,
      ended_at = case when p_end then coalesce(s.ended_at, now()) else null end
  where s.id = p_session_id and s.user_id = p_user_id and s.provider = 'vercel_sandbox';
  return found;
end;
$$;
revoke all on function public.sparkos_update_vercel_sandbox_session(uuid, uuid, text, text, text, text, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.sparkos_update_vercel_sandbox_session(uuid, uuid, text, text, text, text, integer, text, boolean) to service_role;
create or replace function public.sparkos_get_vercel_sandbox_session(p_session_id uuid, p_user_id uuid)
returns table (
  id uuid, user_id uuid, provider_resource_id text, provider_session_id text,
  command_id text, status text, exit_code integer, output text, started_at timestamptz, ended_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  select s.id, s.user_id, s.provider_resource_id, s.provider_session_id,
         s.command_id, s.status, s.exit_code, s.output, s.started_at, s.ended_at
  from private.cloud_compute_sessions s
  where s.id = p_session_id and s.user_id = p_user_id and s.provider = 'vercel_sandbox';
$$;
revoke all on function public.sparkos_get_vercel_sandbox_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.sparkos_get_vercel_sandbox_session(uuid, uuid) to service_role;
create or replace function public.sparkos_list_active_vercel_sandbox_sessions()
returns table (id uuid, user_id uuid, provider_resource_id text, command_id text)
language sql stable security invoker set search_path = ''
as $$
  select s.id, s.user_id, s.provider_resource_id, s.command_id
  from private.cloud_compute_sessions s
  where s.provider = 'vercel_sandbox' and s.status in ('pending', 'running') and s.ended_at is null;
$$;
revoke all on function public.sparkos_list_active_vercel_sandbox_sessions() from public, anon, authenticated;
grant execute on function public.sparkos_list_active_vercel_sandbox_sessions() to service_role;