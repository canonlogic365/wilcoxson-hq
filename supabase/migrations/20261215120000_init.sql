-- Wilcoxson HQ
-- Paste this whole file into the Supabase SQL editor and press Run.
-- It is safe to run a second time on a brand-new project.
--
-- Limits mirrored in supabase/functions/_shared/policy.ts
-- INVITE_DAYS = 7
-- INVITE_LIMIT_PER_HOUR = 5
-- RETENTION_DAYS = 90
-- MONTHLY_CAP_USD = 10
-- MESSAGE_LIMIT_PER_MINUTE = 30
-- SHOUT_MAX = 80
-- MESSAGE_MAX = 2000
-- HQ_LIMIT_PER_HOUR = 20

do $$
begin
  create extension if not exists pgcrypto with schema extensions;
exception when others then
  raise warning 'pgcrypto: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key,
  username text,
  display_name text not null,
  color text not null default '#1f6f68',
  avatar_path text,
  recovery_email text,
  role text not null check (role in ('owner', 'member', 'hq')),
  theme text not null default 'soft' check (theme in ('light', 'dark', 'soft', 'aurora')),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  check (char_length(display_name) between 1 and 40),
  check (color ~ '^#[0-9a-f]{6}$'),
  check (username is null or username ~ '^[a-z0-9_]{3,20}$' or (role = 'hq' and username = 'hq')),
  check (role = 'hq' or username <> 'hq'),
  check (recovery_email is null or recovery_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  check (recovery_email is null or recovery_email !~ '@members\.wilcoxson\.hq$')
);

create unique index if not exists profiles_username_active
  on public.profiles (username)
  where removed_at is null and username is not null;

create unique index if not exists profiles_one_owner
  on public.profiles (role)
  where role = 'owner';

create table if not exists public.signup_permits (
  id uuid primary key default gen_random_uuid(),
  user_email text not null,
  purpose text not null check (purpose in ('owner', 'invite')),
  created_at timestamptz not null default now()
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  created_by uuid not null references public.profiles (id),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create index if not exists invites_created_by_created_at
  on public.invites (created_by, created_at desc);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  kind text not null check (kind in ('family', 'group', 'dm')),
  created_by uuid references public.profiles (id),
  dm_key text unique,
  created_at timestamptz not null default now()
);

create unique index if not exists rooms_one_family
  on public.rooms (kind)
  where kind = 'family';

create table if not exists public.room_members (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  sender_id uuid references public.profiles (id),
  body text not null default '',
  kind text not null check (kind in ('text', 'shout', 'sticker', 'gif', 'photo', 'voice', 'system')),
  reply_to uuid references public.messages (id) on delete set null,
  media_path text,
  gif_url text,
  created_at timestamptz not null default now(),
  check (char_length(body) <= 2000),
  check (kind <> 'shout' or char_length(body) <= 80),
  check (gif_url is null or char_length(gif_url) <= 500)
);

create index if not exists messages_room_created
  on public.messages (room_id, created_at);

create table if not exists public.reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  emoji text not null check (char_length(emoji) between 1 and 8),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  details text not null default '' check (char_length(details) <= 500),
  status text not null check (status in ('todo', 'doing', 'done')),
  assignee_id uuid references public.profiles (id),
  due_on date,
  position integer not null default 0,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tasks_status_position
  on public.tasks (status, position);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.hq_usage (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid,
  room_id uuid,
  action text not null,
  model text not null,
  prompt_tokens integer not null default 0,
  cached_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null,
  month_start date not null
);

create index if not exists hq_usage_month
  on public.hq_usage (month_start);

create table if not exists public.notification_queue (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists notification_queue_unsent
  on public.notification_queue (created_at)
  where sent_at is null;

create table if not exists public.rate_limits (
  bucket text primary key,
  hits integer not null default 0,
  window_start timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and removed_at is null
      and role in ('owner', 'member')
  );
$$;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and removed_at is null
      and role = 'owner'
  );
$$;

create or replace function public.in_room(rid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.room_members
    where room_id = rid
      and user_id = auth.uid()
  );
$$;

-- The first human becomes the owner. The owner can never be demoted or removed.
-- HQ is not a human account. Direct edits cannot change a role.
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
  if new.avatar_path is not null and new.avatar_path is distinct from old.avatar_path then
    if auth.uid() is null or new.avatar_path not like auth.uid()::text || '/%' then
      raise exception 'Choose a photo from your own account';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect
  before insert or update or delete on public.profiles
  for each row execute function public.protect_profiles();

-- Public signup is rejected unless an Edge Function just wrote a one-time permit.
create or replace function public.enforce_invite_only()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  permit_id uuid;
begin
  select id into permit_id
  from public.signup_permits
  where lower(user_email) = lower(new.email)
    and created_at > now() - interval '2 minutes'
  order by created_at desc
  limit 1;

  if permit_id is null then
    raise exception 'Wilcoxson HQ is invite only';
  end if;

  delete from public.signup_permits where id = permit_id;
  return new;
end;
$$;

drop trigger if exists auth_users_invite_only on auth.users;
create trigger auth_users_invite_only
  before insert on auth.users
  for each row execute function public.enforce_invite_only();

create or replace function public.block_owner_auth_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.profiles where id = old.id and role = 'owner') then
    raise exception 'The owner cannot be removed';
  end if;
  perform set_config('wilcoxson.removing', 'on', true);
  update public.profiles
  set removed_at = coalesce(removed_at, now())
  where id = old.id
    and role <> 'owner';
  delete from public.room_members where user_id = old.id;
  delete from public.push_subscriptions where user_id = old.id;
  return old;
end;
$$;

drop trigger if exists auth_users_block_owner_delete on auth.users;
create trigger auth_users_block_owner_delete
  before delete on auth.users
  for each row execute function public.block_owner_auth_delete();

create or replace function public.add_members_to_room()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind = 'dm' then
    return new;
  end if;
  insert into public.room_members (room_id, user_id)
  select new.id, id
  from public.profiles
  where removed_at is null
    and role in ('owner', 'member')
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists rooms_add_members on public.rooms;
create trigger rooms_add_members
  after insert on public.rooms
  for each row execute function public.add_members_to_room();

create or replace function public.add_member_to_rooms()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role not in ('owner', 'member') or new.removed_at is not null then
    return new;
  end if;
  if new.role = 'owner' then
    insert into public.rooms (name, kind, created_by)
    select 'Family', 'family', new.id
    where not exists (select 1 from public.rooms where kind = 'family');
  end if;
  insert into public.room_members (room_id, user_id)
  select id, new.id
  from public.rooms
  where kind in ('family', 'group')
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists profiles_join_rooms on public.profiles;
create trigger profiles_join_rooms
  after insert on public.profiles
  for each row execute function public.add_member_to_rooms();

create or replace function public.protect_family_room()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.kind = 'family' then
    raise exception 'The Family room stays';
  end if;
  return old;
end;
$$;

drop trigger if exists rooms_protect_family on public.rooms;
create trigger rooms_protect_family
  before delete on public.rooms
  for each row execute function public.protect_family_room();

create or replace function public.guard_room_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.room_id is distinct from old.room_id or new.user_id is distinct from old.user_id then
    raise exception 'Membership cannot be moved';
  end if;
  return new;
end;
$$;

drop trigger if exists room_members_guard on public.room_members;
create trigger room_members_guard
  before update on public.room_members
  for each row execute function public.guard_room_member();

create or replace function public.guard_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recent integer;
begin
  if auth.uid() is not null and new.sender_id is distinct from auth.uid() then
    raise exception 'You can only send as yourself';
  end if;
  if auth.uid() is not null and new.kind not in ('text', 'shout', 'sticker', 'gif', 'photo', 'voice') then
    raise exception 'That message type is not allowed';
  end if;
  if new.kind = 'shout' and char_length(btrim(new.body)) > 80 then
    raise exception 'Shouts are 80 characters or fewer';
  end if;
  if new.kind = 'sticker' and new.body not in (
    'porch', 'taco', 'heart', 'coffee', 'cake', 'dog', 'sun', 'stars', 'highfive', 'balloon'
  ) then
    raise exception 'That sticker is not on the porch';
  end if;
  if new.kind = 'gif' then
    if new.gif_url is null
      or (
        new.gif_url !~ '^https://([a-z0-9-]+\.)*giphy\.com/.+'
        and new.gif_url !~ '^https://([a-z0-9-]+\.)*tenor\.com/.+'
      ) then
      raise exception 'GIFs must come from the picker';
    end if;
  end if;
  if new.kind in ('photo', 'voice') and coalesce(new.media_path, '') = '' then
    raise exception 'That message needs a file';
  end if;
  if new.media_path is not null and auth.uid() is not null
     and new.media_path not like auth.uid()::text || '/%' then
    raise exception 'That file is not yours';
  end if;
  if new.reply_to is not null and not exists (
    select 1 from public.messages existing
    where existing.id = new.reply_to
      and existing.room_id = new.room_id
  ) then
    raise exception 'Reply must stay in the same room';
  end if;
  if auth.uid() is not null then
    select count(*) into recent
    from public.messages
    where sender_id = auth.uid()
      and created_at > now() - interval '1 minute';
    if recent >= 30 then
      raise exception 'Slow down a little. You can send 30 messages a minute.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists messages_guard on public.messages;
create trigger messages_guard
  before insert on public.messages
  for each row execute function public.guard_message();

create or replace function public.touch_task()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.created_by is distinct from old.created_by then
    raise exception 'Keep the original creator';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists tasks_touch on public.tasks;
create trigger tasks_touch
  before update on public.tasks
  for each row execute function public.touch_task();

create or replace function public.enqueue_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notification_queue (message_id) values (new.id);
  return new;
end;
$$;

drop trigger if exists messages_enqueue_push on public.messages;
create trigger messages_enqueue_push
  after insert on public.messages
  for each row execute function public.enqueue_notification();

-- ---------------------------------------------------------------------------
-- Member actions. These run with the definer's rights and check the caller.
-- ---------------------------------------------------------------------------

create or replace function public.create_invite()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  recent integer;
  raw_token text;
  token_hash text;
  invite_id uuid := gen_random_uuid();
  exp timestamptz := now() + interval '7 days';
begin
  if not public.is_member() then
    raise exception 'Members only';
  end if;

  select count(*) into recent
  from public.invites
  where created_by = uid
    and created_at > now() - interval '1 hour';

  if recent >= 5 then
    raise exception 'Invite limit reached. You can make 5 invites an hour.';
  end if;

  raw_token := encode(extensions.gen_random_bytes(32), 'hex');
  token_hash := encode(extensions.digest(raw_token, 'sha256'), 'hex');

  insert into public.invites (id, token_hash, created_by, expires_at)
  values (invite_id, token_hash, uid, exp);

  return jsonb_build_object(
    'id', invite_id,
    'token', raw_token,
    'expires_at', exp
  );
end;
$$;

create or replace function public.create_room(room_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  clean text := regexp_replace(btrim(room_name), '\s+', ' ', 'g');
  room_id uuid;
begin
  if not public.is_member() then
    raise exception 'Members only';
  end if;
  if char_length(clean) < 2 or char_length(clean) > 40 then
    raise exception 'Room names need 2 to 40 characters';
  end if;
  insert into public.rooms (name, kind, created_by)
  values (clean, 'group', auth.uid())
  returning id into room_id;
  return room_id;
end;
$$;

create or replace function public.open_dm(other_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  key text;
  room uuid;
begin
  if not public.is_member() then
    raise exception 'Members only';
  end if;
  if other_id = me or not exists (
    select 1 from public.profiles
    where id = other_id
      and removed_at is null
      and role in ('owner', 'member')
  ) then
    raise exception 'Pick a family member';
  end if;

  if me::text < other_id::text then
    key := me::text || ':' || other_id::text;
  else
    key := other_id::text || ':' || me::text;
  end if;

  select id into room from public.rooms where dm_key = key;
  if room is not null then
    return room;
  end if;

  begin
    insert into public.rooms (name, kind, created_by, dm_key)
    values ('Direct message', 'dm', me, key)
    returning id into room;
  exception when unique_violation then
    select id into room from public.rooms where dm_key = key;
    return room;
  end;

  insert into public.room_members (room_id, user_id)
  values (room, me), (room, other_id);
  return room;
end;
$$;

create or replace function public.remove_member(target uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_role text;
  target_role text;
begin
  select role into actor_role
  from public.profiles
  where id = auth.uid()
    and removed_at is null;

  if actor_role is null or actor_role not in ('owner', 'member') then
    raise exception 'Members only';
  end if;
  if target = auth.uid() then
    raise exception 'Ask another adult to remove you';
  end if;

  select role into target_role
  from public.profiles
  where id = target
    and removed_at is null;

  if target_role is null then
    raise exception 'That person is not a member';
  end if;
  if target_role = 'owner' or target_role = 'hq' then
    raise exception 'The owner cannot be removed';
  end if;

  perform set_config('wilcoxson.removing', 'on', true);
  update public.profiles set removed_at = now() where id = target;
  delete from public.room_members where user_id = target;
  delete from public.push_subscriptions where user_id = target;
  delete from auth.users where id = target;
end;
$$;

create or replace function public.save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_member() then
    raise exception 'Members only';
  end if;
  if char_length(coalesce(p_endpoint, '')) < 12 or char_length(p_endpoint) > 2000 then
    raise exception 'That push subscription does not look right';
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth);
end;
$$;

create or replace function public.bump_rate_limit(
  p_bucket text,
  p_max integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.rate_limits%rowtype;
  new_hits integer;
  new_start timestamptz;
begin
  insert into public.rate_limits (bucket, hits, window_start)
  values (p_bucket, 0, now())
  on conflict (bucket) do nothing;

  select * into rec
  from public.rate_limits
  where bucket = p_bucket
  for update;

  if rec.window_start < now() - make_interval(secs => p_window_seconds) then
    new_hits := 1;
    new_start := now();
  else
    new_hits := rec.hits + 1;
    new_start := rec.window_start;
  end if;

  update public.rate_limits
  set hits = new_hits, window_start = new_start
  where bucket = p_bucket;

  return new_hits <= p_max;
end;
$$;

-- Locks the month, refuses the call when the reserve would cross $10, and
-- writes a temporary charge the Edge Function replaces with the real token cost.
create or replace function public.reserve_hq_call(
  p_user uuid,
  p_room uuid,
  p_action text,
  p_month date,
  p_reserve numeric,
  p_cap numeric,
  p_model text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  spent numeric;
  new_id uuid;
begin
  perform pg_advisory_xact_lock(481516);
  select coalesce(sum(cost_usd), 0) into spent
  from public.hq_usage
  where month_start = p_month;

  if spent >= p_cap or spent + p_reserve > p_cap then
    return null;
  end if;

  insert into public.hq_usage (
    user_id, room_id, action, model,
    prompt_tokens, cached_tokens, completion_tokens,
    cost_usd, month_start
  )
  values (
    p_user, p_room, p_action, p_model,
    0, 0, 0,
    p_reserve, p_month
  )
  returning id into new_id;

  return new_id;
end;
$$;

create or replace function public.hq_month_spend(p_month date)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(cost_usd), 0)
  from public.hq_usage
  where month_start = p_month;
$$;

create or replace function public.my_hq_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  start_month date := date_trunc('month', now())::date;
  spent numeric;
  calls integer;
begin
  if not public.is_owner() then
    raise exception 'Owner only';
  end if;
  select coalesce(sum(cost_usd), 0), count(*)
    into spent, calls
  from public.hq_usage
  where month_start = start_month;
  return jsonb_build_object(
    'month', start_month,
    'spent_usd', spent,
    'cap_usd', 10,
    'calls', calls
  );
end;
$$;

-- Deletes chat rows older than 90 days, including the storage records for
-- photos and voice notes. Profile photos are kept.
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

  delete from public.invites
  where expires_at < cutoff;

  delete from public.hq_usage
  where created_at < cutoff;

  delete from public.signup_permits
  where created_at < now() - interval '1 day';

  delete from public.rate_limits
  where window_start < now() - interval '2 days';

  delete from storage.objects
  where bucket_id = 'media'
    and (name = any(media_paths) or created_at < cutoff);
  get diagnostics media_count = row_count;

  return jsonb_build_object(
    'cutoff', cutoff,
    'messages_deleted', msg_count,
    'tasks_deleted', task_count,
    'media_deleted', media_count
  );
end;
$$;

-- Optional backup path for push. It does nothing until SETUP.md vault secrets exist.
create or replace function public.dispatch_push_http()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  base text;
  secret text;
begin
  select decrypted_secret into base
  from vault.decrypted_secrets
  where name = 'project_url'
  limit 1;
  select decrypted_secret into secret
  from vault.decrypted_secrets
  where name = 'service_role_key'
  limit 1;
  if base is null or secret is null then
    return;
  end if;
  perform net.http_post(
    url := rtrim(base, '/') || '/functions/v1/dispatch-push',
    body := '{"source":"cron"}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || secret
    )
  );
exception when others then
  raise warning 'Push cron skipped: %', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------------------
-- HQ, the helper who is not a login
-- ---------------------------------------------------------------------------

insert into public.profiles (id, username, display_name, color, role, theme)
values (
  '00000000-0000-4000-a000-000000000001',
  'hq',
  'HQ',
  '#e0a11b',
  'hq',
  'aurora'
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.signup_permits enable row level security;
alter table public.invites enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.messages enable row level security;
alter table public.reactions enable row level security;
alter table public.tasks enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.hq_usage enable row level security;
alter table public.notification_queue enable row level security;
alter table public.rate_limits enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (public.is_member());

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid() and public.is_member())
  with check (id = auth.uid() and public.is_member());

drop policy if exists invites_select on public.invites;
create policy invites_select on public.invites
  for select to authenticated
  using (public.is_member() and created_by = auth.uid());

drop policy if exists rooms_select on public.rooms;
create policy rooms_select on public.rooms
  for select to authenticated
  using (public.is_member() and public.in_room(id));

drop policy if exists room_members_select on public.room_members;
create policy room_members_select on public.room_members
  for select to authenticated
  using (public.is_member() and public.in_room(room_id));

drop policy if exists room_members_update on public.room_members;
create policy room_members_update on public.room_members
  for update to authenticated
  using (public.is_member() and user_id = auth.uid())
  with check (public.is_member() and user_id = auth.uid());

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages
  for select to authenticated
  using (public.is_member() and public.in_room(room_id));

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages
  for insert to authenticated
  with check (
    public.is_member()
    and public.in_room(room_id)
    and sender_id = auth.uid()
    and kind in ('text', 'shout', 'sticker', 'gif', 'photo', 'voice')
  );

drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages
  for delete to authenticated
  using (public.is_member() and sender_id = auth.uid());

drop policy if exists reactions_select on public.reactions;
create policy reactions_select on public.reactions
  for select to authenticated
  using (
    public.is_member()
    and exists (
      select 1 from public.messages m
      where m.id = reactions.message_id
        and public.in_room(m.room_id)
    )
  );

drop policy if exists reactions_insert on public.reactions;
create policy reactions_insert on public.reactions
  for insert to authenticated
  with check (
    public.is_member()
    and user_id = auth.uid()
    and exists (
      select 1 from public.messages m
      where m.id = message_id
        and public.in_room(m.room_id)
    )
  );

drop policy if exists reactions_delete on public.reactions;
create policy reactions_delete on public.reactions
  for delete to authenticated
  using (public.is_member() and user_id = auth.uid());

drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks
  for select to authenticated
  using (public.is_member());

drop policy if exists tasks_insert on public.tasks;
create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (public.is_member() and created_by = auth.uid());

drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks
  for update to authenticated
  using (public.is_member())
  with check (public.is_member());

drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks
  for delete to authenticated
  using (public.is_member());

drop policy if exists push_select on public.push_subscriptions;
create policy push_select on public.push_subscriptions
  for select to authenticated
  using (public.is_member() and user_id = auth.uid());

drop policy if exists push_delete on public.push_subscriptions;
create policy push_delete on public.push_subscriptions
  for delete to authenticated
  using (public.is_member() and user_id = auth.uid());

drop policy if exists hq_usage_select on public.hq_usage;
create policy hq_usage_select on public.hq_usage
  for select to authenticated
  using (public.is_owner());

-- signup_permits, notification_queue, and rate_limits have RLS and no policies,
-- so the anon and authenticated keys cannot read or write them.

-- ---------------------------------------------------------------------------
-- Grants. The service role is used only inside Edge Functions.
-- ---------------------------------------------------------------------------

revoke all on public.profiles from anon, authenticated;
grant select, update on public.profiles to authenticated;

revoke all on public.signup_permits from anon, authenticated;
revoke all on public.invites from anon, authenticated;
grant select on public.invites to authenticated;

revoke all on public.rooms from anon, authenticated;
grant select on public.rooms to authenticated;

revoke all on public.room_members from anon, authenticated;
grant select, update on public.room_members to authenticated;

revoke all on public.messages from anon, authenticated;
grant select, insert, delete on public.messages to authenticated;

revoke all on public.reactions from anon, authenticated;
grant select, insert, delete on public.reactions to authenticated;

revoke all on public.tasks from anon, authenticated;
grant select, insert, update, delete on public.tasks to authenticated;

revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

revoke all on public.hq_usage from anon, authenticated;
grant select on public.hq_usage to authenticated;

revoke all on public.notification_queue from anon, authenticated;
revoke all on public.rate_limits from anon, authenticated;

grant all on public.profiles to service_role;
grant all on public.signup_permits to service_role;
grant all on public.invites to service_role;
grant all on public.rooms to service_role;
grant all on public.room_members to service_role;
grant all on public.messages to service_role;
grant all on public.reactions to service_role;
grant all on public.tasks to service_role;
grant all on public.push_subscriptions to service_role;
grant all on public.hq_usage to service_role;
grant all on public.notification_queue to service_role;
grant all on public.rate_limits to service_role;

revoke all on function public.is_member() from public;
revoke all on function public.is_owner() from public;
revoke all on function public.in_room(uuid) from public;
grant execute on function public.is_member() to anon, authenticated, service_role;
grant execute on function public.is_owner() to anon, authenticated, service_role;
grant execute on function public.in_room(uuid) to anon, authenticated, service_role;

revoke all on function public.create_invite() from public;
revoke all on function public.create_room(text) from public;
revoke all on function public.open_dm(uuid) from public;
revoke all on function public.remove_member(uuid) from public;
revoke all on function public.save_push_subscription(text, text, text) from public;
revoke all on function public.my_hq_usage() from public;
grant execute on function public.create_invite() to authenticated;
grant execute on function public.create_room(text) to authenticated;
grant execute on function public.open_dm(uuid) to authenticated;
grant execute on function public.remove_member(uuid) to authenticated;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.my_hq_usage() to authenticated;

revoke all on function public.bump_rate_limit(text, integer, integer) from public;
revoke all on function public.reserve_hq_call(uuid, uuid, text, date, numeric, numeric, text) from public;
revoke all on function public.hq_month_spend(date) from public;
revoke all on function public.sweep_retention() from public;
revoke all on function public.dispatch_push_http() from public;
grant execute on function public.bump_rate_limit(text, integer, integer) to service_role;
grant execute on function public.reserve_hq_call(uuid, uuid, text, date, numeric, numeric, text) to service_role;
grant execute on function public.hq_month_spend(date) to service_role;
grant execute on function public.sweep_retention() to service_role;
grant execute on function public.dispatch_push_http() to service_role;

-- ---------------------------------------------------------------------------
-- Private storage. Signed URLs are created by a signed-in member.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'media',
    'media',
    false,
    10485760,
    array[
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/aac'
    ]
  ),
  (
    'avatars',
    'avatars',
    false,
    2097152,
    array['image/jpeg', 'image/png', 'image/webp']
  )
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists media_read on storage.objects;
create policy media_read on storage.objects
  for select to authenticated
  using (bucket_id in ('media', 'avatars') and public.is_member());

drop policy if exists media_insert on storage.objects;
create policy media_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('media', 'avatars')
    and public.is_member()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists media_update on storage.objects;
create policy media_update on storage.objects
  for update to authenticated
  using (
    bucket_id in ('media', 'avatars')
    and public.is_member()
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id in ('media', 'avatars')
    and public.is_member()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists media_delete on storage.objects;
create policy media_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('media', 'avatars')
    and public.is_member()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------

alter table public.messages replica identity full;
alter table public.reactions replica identity full;
alter table public.tasks replica identity full;
alter table public.profiles replica identity full;
alter table public.rooms replica identity full;
alter table public.room_members replica identity full;

do $pub$
declare
  t text;
begin
  foreach t in array array['messages', 'reactions', 'tasks', 'profiles', 'rooms', 'room_members']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception
      when duplicate_object then null;
      when others then
        if sqlerrm ilike '%already member%' then
          null;
        else
          raise warning 'Realtime for % was not enabled (%). In the dashboard, open Database then Publications.', t, sqlerrm;
        end if;
    end;
  end loop;
end
$pub$;

-- ---------------------------------------------------------------------------
-- Daily cleanup. If pg_cron is off, the warning is expected. See SETUP.md.
-- ---------------------------------------------------------------------------

do $cron$
declare
  existing bigint;
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron is not available (%). Schedule the retention Edge Function instead. See SETUP.md.', sqlerrm;
    return;
  end;

  select jobid into existing from cron.job where jobname = 'wilcoxson-retention-daily' limit 1;
  if existing is not null then
    perform cron.unschedule(existing);
  end if;
  perform cron.schedule(
    'wilcoxson-retention-daily',
    '20 4 * * *',
    'select public.sweep_retention()'
  );

  select jobid into existing from cron.job where jobname = 'wilcoxson-push' limit 1;
  if existing is not null then
    perform cron.unschedule(existing);
  end if;
  perform cron.schedule(
    'wilcoxson-push',
    '*/2 * * * *',
    'select public.dispatch_push_http()'
  );
exception when others then
  raise warning 'Schedules were not created (%). See SETUP.md.', sqlerrm;
end
$cron$;

notify pgrst, 'reload schema';
