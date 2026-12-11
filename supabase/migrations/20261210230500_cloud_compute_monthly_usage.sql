create table if not exists private.cloud_compute_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  instance_id text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  constraint cloud_compute_sessions_valid_window check (ended_at is null or ended_at >= started_at)
);
create index if not exists cloud_compute_sessions_user_started_idx on private.cloud_compute_sessions (user_id, started_at desc);
create unique index if not exists cloud_compute_sessions_one_active_per_user on private.cloud_compute_sessions (user_id) where ended_at is null;
alter table private.cloud_compute_sessions enable row level security;
revoke all on table private.cloud_compute_sessions from public, anon, authenticated;
grant select, insert, update on table private.cloud_compute_sessions to service_role;
create or replace function public.sparkos_get_cloud_compute_usage(p_user_id uuid)
returns table (period_start timestamptz, runtime_seconds bigint, startup_count bigint, active_sessions bigint)
language sql stable security invoker set search_path = ''
as $$
  with bounds as (
    select date_trunc('month', now()) as month_start,
           date_trunc('month', now()) + interval '1 month' as next_month,
           now() as current_time
  )
  select bounds.month_start,
    coalesce((
      select sum(greatest(0, extract(epoch from (
        least(coalesce(s.ended_at, bounds.current_time), bounds.current_time)
        - greatest(s.started_at, bounds.month_start)
      )))::bigint)
      from private.cloud_compute_sessions s
      where s.user_id = p_user_id and s.started_at < bounds.current_time
        and coalesce(s.ended_at, bounds.current_time) > bounds.month_start
    ), 0)::bigint,
    (select count(*)::bigint from private.cloud_compute_sessions s
      where s.user_id = p_user_id and s.started_at >= bounds.month_start and s.started_at < bounds.next_month),
    (select count(*)::bigint from private.cloud_compute_sessions s
      where s.user_id = p_user_id and s.ended_at is null)
  from bounds;
$$;
revoke all on function public.sparkos_get_cloud_compute_usage(uuid) from public, anon, authenticated;
grant execute on function public.sparkos_get_cloud_compute_usage(uuid) to service_role;
