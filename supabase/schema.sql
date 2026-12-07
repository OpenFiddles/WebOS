-- Run once in Supabase SQL Editor. Keep Row Level Security enabled.
create table if not exists public.webos_cloud_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.webos_cloud_data enable row level security;
drop policy if exists "Users can read their own WebOS cloud data" on public.webos_cloud_data;
create policy "Users can read their own WebOS cloud data" on public.webos_cloud_data for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can create their own WebOS cloud data" on public.webos_cloud_data;
create policy "Users can create their own WebOS cloud data" on public.webos_cloud_data for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can update their own WebOS cloud data" on public.webos_cloud_data;
create policy "Users can update their own WebOS cloud data" on public.webos_cloud_data for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.webos_cloud_data to authenticated;


-- Chapple global chat. Anonymous Supabase sessions use the authenticated role.
create table if not exists public.chapple_global_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists chapple_global_messages_created_at_idx
  on public.chapple_global_messages (created_at desc);

alter table public.chapple_global_messages enable row level security;
drop policy if exists "Authenticated users can read Chapple messages" on public.chapple_global_messages;
create policy "Authenticated users can read Chapple messages"
  on public.chapple_global_messages for select to authenticated using (true);
drop policy if exists "Users can send Chapple messages as themselves" on public.chapple_global_messages;
create policy "Users can send Chapple messages as themselves"
  on public.chapple_global_messages for insert to authenticated
  with check (
    auth.uid() = sender_id
    and char_length(trim(content)) between 1 and 2000
  );
grant select, insert on public.chapple_global_messages to authenticated;

-- Private Realtime channel access is limited to authenticated WebOS sessions.
drop policy if exists "Authenticated users can join Chapple global chat" on realtime.messages;
create policy "Authenticated users can join Chapple global chat"
  on realtime.messages for select to authenticated
  using (realtime.topic() = 'chapple:global');

create or replace function public.broadcast_chapple_global_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object(
      'type', 'broadcast',
      'event', 'INSERT',
      'payload', jsonb_build_object('new', to_jsonb(new))
    ),
    'INSERT',
    'chapple:global',
    true
  );
  return new;
end;
$$;

drop trigger if exists chapple_global_message_broadcast on public.chapple_global_messages;
create trigger chapple_global_message_broadcast
  after insert on public.chapple_global_messages
  for each row execute function public.broadcast_chapple_global_message();
