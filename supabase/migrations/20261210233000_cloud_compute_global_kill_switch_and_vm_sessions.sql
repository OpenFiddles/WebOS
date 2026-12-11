create table if not exists private.cloud_compute_control (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default true,
  reason text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table private.cloud_compute_control enable row level security;
revoke all on table private.cloud_compute_control from public, anon, authenticated;
grant select, insert, update on table private.cloud_compute_control to service_role;
insert into private.cloud_compute_control (singleton, enabled, reason)
values (true, true, 'Cloud Compute available')
on conflict (singleton) do nothing;
drop index if exists private.cloud_compute_sessions_one_active_per_user;
create unique index if not exists cloud_compute_sessions_one_active_per_instance
  on private.cloud_compute_sessions (instance_id) where ended_at is null;
create or replace function public.sparkos_get_cloud_compute_control()
returns table (enabled boolean, reason text, updated_at timestamptz, updated_by uuid)
language sql stable security invoker set search_path = ''
as $$
  select c.enabled, c.reason, c.updated_at, c.updated_by
  from private.cloud_compute_control c
  where c.singleton = true;
$$;
revoke all on function public.sparkos_get_cloud_compute_control() from public, anon, authenticated;
grant execute on function public.sparkos_get_cloud_compute_control() to service_role;
create or replace function public.sparkos_set_cloud_compute_control(p_enabled boolean, p_reason text, p_actor uuid)
returns table (enabled boolean, reason text, updated_at timestamptz, updated_by uuid)
language plpgsql security invoker set search_path = ''
as $$
begin
  update private.cloud_compute_control c
  set enabled = p_enabled, reason = nullif(left(coalesce(p_reason, ''), 240), ''),
      updated_by = p_actor, updated_at = now()
  where c.singleton = true;
  return query select c.enabled, c.reason, c.updated_at, c.updated_by
  from private.cloud_compute_control c where c.singleton = true;
end;
$$;
revoke all on function public.sparkos_set_cloud_compute_control(boolean, text, uuid) from public, anon, authenticated;
grant execute on function public.sparkos_set_cloud_compute_control(boolean, text, uuid) to service_role;