-- HQ as a room member, plans, reminders, catch-up cache, and kid prompt log.
-- Paste this whole file into the Supabase SQL editor after the first migration.
-- It is safe to run twice.

alter table public.profiles add column if not exists is_kid boolean not null default false;
alter table public.profiles add column if not exists last_seen_at timestamptz;

-- Kid flag changes go through set_kid_flag, not a direct edit.
create or replace function public.protect_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'The owner cannot be removed';
  end if;

  if new.username is not null then
    new.username := lower(new.username);
  end if;
  new.display_name := regexp_replace(btrim(new.display_name), '\s+', ' ', 'g');

  if tg_op = 'INSERT' then
    if new.role = 'hq' then
      return new;
    end if;
    if not exists (select 1 from public.profiles where role = 'owner') then
      new.role := 'owner';
    elsif new.role = 'owner' then
      raise exception 'There is already an owner';
    else
      new.role := 'member';
    end if;
    return new;
  end if;

  if old.role is distinct from new.role then
    raise exception 'Roles cannot be changed here';
  end if;
  if old.role = 'owner' and new.role is distinct from 'owner' then
    raise exception 'The owner role cannot be changed';
  end if;
  if new.removed_at is distinct from old.removed_at then
    if current_setting('wilcoxson.removing', true) is distinct from 'on' then
      raise exception 'The owner cannot be removed';
    end if;
    if old.role = 'owner' or old.role = 'hq' then
      raise exception 'The owner cannot be removed';
    end if;
  end if;
  if new.is_kid is distinct from old.is_kid then
    if current_setting('wilcoxson.kidflag', true) is distinct from 'on' then
      raise exception 'Adults set the kid flag';
    end if;
    if old.role = 'owner' or old.role = 'hq' then
      raise exception 'That account cannot be marked as a kid';
    end if;
  end if;
  if new.avatar_path is not null and new.avatar_path is distinct from old.avatar_path then
    if auth.uid() is null or new.avatar_path not like auth.uid()::text || '/%' then
      raise exception 'Choose a photo from your own account';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.is_adult()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and removed_at is null
      and is_kid = false
      and role in ('owner', 'member')
  );
$$;

-- HQ joins every new room, including direct messages.
create or replace function public.add_members_to_room()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind <> 'dm' then
    insert into public.room_members (room_id, user_id)
    select new.id, id
    from public.profiles
    where removed_at is null
      and role in ('owner', 'member')
    on conflict do nothing;
  end if;
  insert into public.room_members (room_id, user_id)
  select new.id, id
  from public.profiles
  where role = 'hq'
  on conflict do nothing;
  return new;
end;
$$;

insert into public.room_members (room_id, user_id)
select rooms.id, profiles.id
from public.rooms
cross join public.profiles
where profiles.role = 'hq'
on conflict do nothing;

create table if not exists public.plan_cards (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  created_at timestamptz not null default now()
);

create table if not exists public.plan_items (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plan_cards (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 200),
  done boolean not null default false,
  assignee_id uuid references public.profiles (id),
  position integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  created_by uuid references public.profiles (id),
  body text not null check (char_length(body) between 1 and 300),
  due_at timestamptz not null,
  fired_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists reminders_due on public.reminders (due_at) where fired_at is null;

create table if not exists public.hq_catchups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  summary text not null,
  covers_since timestamptz,
  created_at timestamptz not null default now(),
  dismissed_at timestamptz
);

create table if not exists public.hq_prompts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  body text not null,
  is_kid boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.plan_cards enable row level security;
alter table public.plan_items enable row level security;
alter table public.reminders enable row level security;
alter table public.hq_catchups enable row level security;
alter table public.hq_prompts enable row level security;

drop policy if exists plan_cards_select on public.plan_cards;
create policy plan_cards_select on public.plan_cards
  for select to authenticated
  using (public.is_member() and public.in_room(room_id));

drop policy if exists plan_items_select on public.plan_items;
create policy plan_items_select on public.plan_items
  for select to authenticated
  using (
    public.is_member()
    and exists (
      select 1 from public.plan_cards card
      where card.id = plan_items.plan_id
        and public.in_room(card.room_id)
    )
  );

drop policy if exists plan_items_update on public.plan_items;
create policy plan_items_update on public.plan_items
  for update to authenticated
  using (
    public.is_member()
    and exists (
      select 1 from public.plan_cards card
      where card.id = plan_items.plan_id
        and public.in_room(card.room_id)
    )
  )
  with check (
    public.is_member()
    and exists (
      select 1 from public.plan_cards card
      where card.id = plan_items.plan_id
        and public.in_room(card.room_id)
    )
  );

drop policy if exists reminders_select on public.reminders;
create policy reminders_select on public.reminders
  for select to authenticated
  using (public.is_member() and public.in_room(room_id));

drop policy if exists catchups_select on public.hq_catchups;
create policy catchups_select on public.hq_catchups
  for select to authenticated
  using (public.is_member() and user_id = auth.uid());

drop policy if exists catchups_update on public.hq_catchups;
create policy catchups_update on public.hq_catchups
  for update to authenticated
  using (public.is_member() and user_id = auth.uid())
  with check (public.is_member() and user_id = auth.uid());

drop policy if exists kid_prompts_select on public.hq_prompts;
create policy kid_prompts_select on public.hq_prompts
  for select to authenticated
  using (public.is_adult() and is_kid = true);

revoke all on public.plan_cards from anon, authenticated;
grant select on public.plan_cards to authenticated;
revoke all on public.plan_items from anon, authenticated;
grant select, update on public.plan_items to authenticated;
revoke all on public.reminders from anon, authenticated;
grant select on public.reminders to authenticated;
revoke all on public.hq_catchups from anon, authenticated;
grant select, update on public.hq_catchups to authenticated;
revoke all on public.hq_prompts from anon, authenticated;
grant select on public.hq_prompts to authenticated;

grant all on public.plan_cards to service_role;
grant all on public.plan_items to service_role;
grant all on public.reminders to service_role;
grant all on public.hq_catchups to service_role;
grant all on public.hq_prompts to service_role;

create or replace function public.guard_plan_item()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and (
    new.plan_id is distinct from old.plan_id
    or new.label is distinct from old.label
    or new.assignee_id is distinct from old.assignee_id
    or new.position is distinct from old.position
  ) then
    raise exception 'You can only check an item off';
  end if;
  return new;
end;
$$;

drop trigger if exists plan_items_guard on public.plan_items;
create trigger plan_items_guard
  before update on public.plan_items
  for each row execute function public.guard_plan_item();

create or replace function public.set_hq_membership(p_room uuid, p_present boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  hq uuid := '00000000-0000-4000-a000-000000000001';
begin
  if not public.is_adult() then
    raise exception 'Adults only';
  end if;
  if not public.in_room(p_room) then
    raise exception 'You are not in that room';
  end if;
  if p_present then
    insert into public.room_members (room_id, user_id) values (p_room, hq)
    on conflict do nothing;
  else
    delete from public.room_members where room_id = p_room and user_id = hq;
  end if;
end;
$$;

create or replace function public.set_kid_flag(p_target uuid, p_kid boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_role text;
begin
  if not public.is_adult() then
    raise exception 'Adults only';
  end if;
  if p_target = auth.uid() then
    raise exception 'Ask another adult to set that';
  end if;
  select role into target_role from public.profiles where id = p_target and removed_at is null;
  if target_role is distinct from 'member' then
    raise exception 'Only a member account can be marked as a kid';
  end if;
  perform set_config('wilcoxson.kidflag', 'on', true);
  update public.profiles set is_kid = p_kid where id = p_target;
end;
$$;

create or replace function public.fire_due_reminders()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  rec record;
  sent integer := 0;
begin
  for rec in
    select id, room_id, body
    from public.reminders
    where fired_at is null
      and due_at <= now()
    order by due_at
    for update skip locked
  loop
    insert into public.messages (room_id, sender_id, body, kind)
    values (
      rec.room_id,
      '00000000-0000-4000-a000-000000000001',
      'Reminder: ' || rec.body,
      'text'
    );
    update public.reminders set fired_at = now() where id = rec.id;
    sent := sent + 1;
  end loop;
  return sent;
end;
$$;

create or replace function public.sweep_retention()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  cutoff timestamptz := now() - interval '90 days';
  media_paths text[];
  msg_count integer := 0;
  task_count integer := 0;
  media_count integer := 0;
  plan_count integer := 0;
  reminder_count integer := 0;
  catchup_count integer := 0;
  prompt_count integer := 0;
begin
  select coalesce(array_agg(media_path), '{}')
    into media_paths
  from public.messages
  where created_at < cutoff
    and media_path is not null;

  delete from public.messages where created_at < cutoff;
  get diagnostics msg_count = row_count;

  delete from public.tasks where created_at < cutoff;
  get diagnostics task_count = row_count;

  delete from public.plan_items where created_at < cutoff;
  delete from public.plan_cards where created_at < cutoff;
  get diagnostics plan_count = row_count;

  delete from public.reminders where created_at < cutoff;
  get diagnostics reminder_count = row_count;

  delete from public.hq_catchups where created_at < cutoff;
  get diagnostics catchup_count = row_count;

  delete from public.hq_prompts where created_at < cutoff;
  get diagnostics prompt_count = row_count;

  delete from public.invites where expires_at < cutoff;
  delete from public.hq_usage where created_at < cutoff;
  delete from public.signup_permits where created_at < now() - interval '1 day';
  delete from public.rate_limits where window_start < now() - interval '2 days';

  delete from storage.objects
  where bucket_id = 'media'
    and (name = any(media_paths) or created_at < cutoff);
  get diagnostics media_count = row_count;

  return jsonb_build_object(
    'cutoff', cutoff,
    'messages_deleted', msg_count,
    'tasks_deleted', task_count,
    'plans_deleted', plan_count,
    'reminders_deleted', reminder_count,
    'catchups_deleted', catchup_count,
    'prompts_deleted', prompt_count,
    'media_deleted', media_count
  );
end;
$$;

revoke all on function public.is_adult() from public;
grant execute on function public.is_adult() to anon, authenticated, service_role;
revoke all on function public.set_hq_membership(uuid, boolean) from public;
revoke all on function public.set_kid_flag(uuid, boolean) from public;
grant execute on function public.set_hq_membership(uuid, boolean) to authenticated;
grant execute on function public.set_kid_flag(uuid, boolean) to authenticated;
revoke all on function public.fire_due_reminders() from public;
grant execute on function public.fire_due_reminders() to service_role;
revoke all on function public.sweep_retention() from public;
grant execute on function public.sweep_retention() to service_role;

alter table public.plan_cards replica identity full;
alter table public.plan_items replica identity full;
alter table public.reminders replica identity full;

do $pub$
declare
  t text;
begin
  foreach t in array array['plan_cards', 'plan_items', 'reminders']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception
      when duplicate_object then null;
      when others then
        if sqlerrm ilike '%already member%' then null;
        else raise warning 'Realtime for % was not enabled (%)', t, sqlerrm;
        end if;
    end;
  end loop;
end
$pub$;

do $cron$
declare
  existing bigint;
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron is not available (%). Reminders will wait until it is on. See SETUP.md.', sqlerrm;
    return;
  end;
  select jobid into existing from cron.job where jobname = 'wilcoxson-reminders' limit 1;
  if existing is not null then
    perform cron.unschedule(existing);
  end if;
  perform cron.schedule(
    'wilcoxson-reminders',
    '* * * * *',
    'select public.fire_due_reminders()'
  );
exception when others then
  raise warning 'Reminder schedule was not created (%). See SETUP.md.', sqlerrm;
end
$cron$;

notify pgrst, 'reload schema';
