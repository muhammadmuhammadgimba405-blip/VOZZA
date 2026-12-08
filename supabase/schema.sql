-- ============================================================================
-- VOZZA — complete Supabase backend (tables, RLS, storage, functions, realtime)
--
-- HOW TO RUN (safe, non-destructive, safe to re-run):
--   Supabase Dashboard → your project "VOZZA" → SQL Editor → New query
--   → paste this ENTIRE file → Run.
--
-- This script NEVER drops a table and never deletes rows:
--   • tables use CREATE TABLE IF NOT EXISTS
--   • new columns use ADD COLUMN IF NOT EXISTS
--   • policies are dropped and recreated (policies hold no data)
--   • seed data is only inserted when the table is still empty
--
-- What it creates
--   1. 11 tables + relationships (profiles, rooms, chat, gifts, videos, likes,
--      challenges, entries, votes, rewarded-ad views) + gift price catalog
--   2. Row Level Security on every table (authenticated-only reads, self writes)
--   3. Column-level protection: nobody can edit their own Gold, earnings,
--      like counters, room totals, or write gifts/ad-views directly
--   4. 4 PRIVATE storage buckets: videos, posters (images), voice, avatars
--      with per-user folder policies (each user can only write their own files)
--   5. Backend functions: profile bootstrap, gift sending, rewarded ad,
--      like toggles, voice-entry recording path
--   6. Realtime publication for chat, presence, gifts, rooms, videos
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. TABLES
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  username text,
  display_name text,
  country text default 'WORLDWIDE',
  avatar_url text,
  gold integer not null default 50,
  earnings_gold integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  owner_name text not null default 'Host',
  title text not null,
  description text default '',
  availability text[] not null default '{WORLDWIDE}',
  is_live boolean not null default true,
  gift_gold integer not null default 0,
  listener_count integer not null default 1,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  last_gift_at timestamptz
);
create index if not exists rooms_live_gifts_idx on public.rooms (is_live, gift_gold desc);

create table if not exists public.room_participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null default 'Guest',
  role text not null default 'listener' check (role in ('host', 'speaker', 'listener')),
  mic_on boolean not null default false,
  is_muted boolean not null default false,
  joined_at timestamptz not null default now(),
  left_at timestamptz
);
create index if not exists participants_room_idx on public.room_participants (room_id, left_at);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null default 'Guest',
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists messages_room_idx on public.messages (room_id, created_at);

create table if not exists public.gifts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  from_user uuid not null references public.profiles (id) on delete cascade,
  from_name text not null default 'Guest',
  to_user uuid not null references public.profiles (id) on delete cascade,
  gift_key text not null,
  gold integer not null check (gold > 0),
  created_at timestamptz not null default now()
);
create index if not exists gifts_room_idx on public.gifts (room_id, created_at desc);

create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null default 'VOZZA creator',
  caption text default '',
  country text not null default 'WORLDWIDE',
  storage_path text,
  public_url text not null default '',
  poster_url text,
  likes integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists videos_country_idx on public.videos (country, created_at desc);

-- private-storage columns added in this version (existing rows keep working)
alter table public.videos add column if not exists poster_path text;
alter table public.videos add column if not exists mime_type text;

create table if not exists public.video_likes (
  video_id uuid not null references public.videos (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (video_id, user_id)
);

create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text default '',
  country text not null default 'WORLDWIDE',
  prize_gold integer not null default 50,
  ends_at timestamptz not null default (now() + interval '14 days'),
  created_at timestamptz not null default now()
);

create table if not exists public.challenge_entries (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null default 'Singer',
  audio_url text,
  likes integer not null default 0,
  created_at timestamptz not null default now(),
  unique (challenge_id, user_id)
);

-- private voice recordings (bucket "voice"), added in this version
alter table public.challenge_entries add column if not exists audio_path text;

create table if not exists public.challenge_likes (
  entry_id uuid not null references public.challenge_entries (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (entry_id, user_id)
);

create table if not exists public.ad_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null default current_date,
  created_at timestamptz not null default now()
);
create index if not exists ad_views_user_day_idx on public.ad_views (user_id, day);

-- gift price catalog: the server decides prices, never the client
create table if not exists public.voz_gift_catalog (
  key text primary key,
  label text not null,
  emoji text not null default '🎁',
  gold integer not null check (gold > 0)
);

insert into public.voz_gift_catalog (key, label, emoji, gold) values
  ('rose',  'Rose',  '🌹', 1),
  ('heart', 'Heart', '💖', 5),
  ('crown', 'Crown', '👑', 20)
on conflict (key) do update
  set label = excluded.label, emoji = excluded.emoji, gold = excluded.gold;

-- ---------------------------------------------------------------------------
-- 2. ROW LEVEL SECURITY
-- Every table is locked down: reads require a signed-in user, writes must be
-- your own row, and money/counter columns are only writable by the functions
-- in section 5 (SECURITY DEFINER, runs as the table owner).
-- ---------------------------------------------------------------------------

alter table public.profiles            enable row level security;
alter table public.rooms               enable row level security;
alter table public.room_participants   enable row level security;
alter table public.messages            enable row level security;
alter table public.gifts               enable row level security;
alter table public.videos              enable row level security;
alter table public.video_likes         enable row level security;
alter table public.challenges          enable row level security;
alter table public.challenge_entries   enable row level security;
alter table public.challenge_likes     enable row level security;
alter table public.ad_views            enable row level security;
alter table public.voz_gift_catalog    enable row level security;

-- profiles ------------------------------------------------------------------
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (true);

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles for insert to authenticated
  with check (auth.uid() = id);

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

-- rooms ---------------------------------------------------------------------
drop policy if exists rooms_read on public.rooms;
create policy rooms_read on public.rooms for select to authenticated using (true);

drop policy if exists rooms_insert_self on public.rooms;
create policy rooms_insert_self on public.rooms for insert to authenticated
  with check (auth.uid() = owner_id);

drop policy if exists rooms_update_host on public.rooms;
create policy rooms_update_host on public.rooms for update to authenticated
  using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists rooms_delete_host on public.rooms;
create policy rooms_delete_host on public.rooms for delete to authenticated
  using (auth.uid() = owner_id);

-- participants --------------------------------------------------------------
drop policy if exists participants_read on public.room_participants;
create policy participants_read on public.room_participants for select to authenticated using (true);

drop policy if exists participants_insert_self on public.room_participants;
create policy participants_insert_self on public.room_participants for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists participants_update_self on public.room_participants;
create policy participants_update_self on public.room_participants for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- the host of a room can mute / unmute / remove anyone in their own room
drop policy if exists participants_host_manage on public.room_participants;
create policy participants_host_manage on public.room_participants for update to authenticated
  using (exists (select 1 from public.rooms r where r.id = room_id and r.owner_id = auth.uid()));

drop policy if exists participants_host_delete on public.room_participants;
create policy participants_host_delete on public.room_participants for delete to authenticated
  using (exists (select 1 from public.rooms r where r.id = room_id and r.owner_id = auth.uid()));

-- chat ----------------------------------------------------------------------
drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select to authenticated using (true);

drop policy if exists messages_insert_self on public.messages;
create policy messages_insert_self on public.messages for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists messages_delete_self on public.messages;
create policy messages_delete_self on public.messages for delete to authenticated
  using (auth.uid() = user_id);

-- gifts: read only through RLS, written only by voz_send_gift()
drop policy if exists gifts_read on public.gifts;
create policy gifts_read on public.gifts for select to authenticated using (true);

drop policy if exists gifts_insert_self on public.gifts;

-- videos --------------------------------------------------------------------
drop policy if exists videos_read on public.videos;
create policy videos_read on public.videos for select to authenticated using (true);

drop policy if exists videos_insert_self on public.videos;
create policy videos_insert_self on public.videos for insert to authenticated
  with check (
    auth.uid() = user_id
    and (storage_path is null or storage_path like auth.uid()::text || '/%')
  );

drop policy if exists videos_update_self on public.videos;
create policy videos_update_self on public.videos for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists videos_delete_self on public.videos;
create policy videos_delete_self on public.videos for delete to authenticated
  using (auth.uid() = user_id);

-- video likes ---------------------------------------------------------------
drop policy if exists video_likes_read on public.video_likes;
create policy video_likes_read on public.video_likes for select to authenticated using (true);

drop policy if exists video_likes_insert_self on public.video_likes;
create policy video_likes_insert_self on public.video_likes for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists video_likes_delete_self on public.video_likes;
create policy video_likes_delete_self on public.video_likes for delete to authenticated
  using (auth.uid() = user_id);

-- challenges ----------------------------------------------------------------
drop policy if exists challenges_read on public.challenges;
create policy challenges_read on public.challenges for select to authenticated using (true);

drop policy if exists challenges_insert_auth on public.challenges;
create policy challenges_insert_auth on public.challenges for insert to authenticated
  with check (auth.uid() is not null);

drop policy if exists entries_read on public.challenge_entries;
create policy entries_read on public.challenge_entries for select to authenticated using (true);

drop policy if exists entries_insert_self on public.challenge_entries;
create policy entries_insert_self on public.challenge_entries for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists entries_update_self on public.challenge_entries;
create policy entries_update_self on public.challenge_entries for update to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists entry_likes_read on public.challenge_likes;
create policy entry_likes_read on public.challenge_likes for select to authenticated using (true);

drop policy if exists entry_likes_insert_self on public.challenge_likes;
create policy entry_likes_insert_self on public.challenge_likes for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists entry_likes_delete_self on public.challenge_likes;
create policy entry_likes_delete_self on public.challenge_likes for delete to authenticated
  using (auth.uid() = user_id);

-- rewarded ads: your own history only, written by voz_claim_ad_gold() --------
drop policy if exists ad_views_read_self on public.ad_views;
create policy ad_views_read_self on public.ad_views for select to authenticated
  using (auth.uid() = user_id);

-- gift catalog is public reference data -------------------------------------
drop policy if exists gift_catalog_read on public.voz_gift_catalog;
create policy gift_catalog_read on public.voz_gift_catalog for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 3. COLUMN-LEVEL PROTECTION (stops Gold / counter tampering by clients)
-- ---------------------------------------------------------------------------

revoke update (gold, earnings_gold, email, created_at) on public.profiles from anon, authenticated;
revoke select (email) on public.profiles from anon, authenticated;

revoke update (likes) on public.videos from anon, authenticated;
revoke update (likes, audio_path) on public.challenge_entries from anon, authenticated;
revoke update (gift_gold, last_gift_at, listener_count) on public.rooms from anon, authenticated;

revoke insert, update, delete on public.gifts from anon, authenticated;
revoke insert, update, delete on public.ad_views from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. PROFILE BOOTSTRAP — every new auth user gets a profile with 50 Gold
-- ---------------------------------------------------------------------------

create or replace function public.voz_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, username, display_name, country, gold)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'username', split_part(coalesce(new.email, 'vozza'), '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'display_name', new.raw_user_meta_data ->> 'username', split_part(coalesce(new.email, 'vozza'), '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'country', 'WORLDWIDE'),
    50
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists voz_on_auth_user_created on auth.users;
create trigger voz_on_auth_user_created
  after insert on auth.users
  for each row execute function public.voz_handle_new_user();

-- ---------------------------------------------------------------------------
-- 5. BACKEND FUNCTIONS
-- ---------------------------------------------------------------------------

-- Gifts: price comes from voz_gift_catalog, Gold is deducted atomically,
-- the host receives 70%, and the room total is updated — all server side.
drop function if exists public.voz_send_gift(uuid, uuid, text, integer);

create or replace function public.voz_send_gift(
  p_room_id uuid,
  p_gift_key text
)
returns table (gold integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sender uuid := auth.uid();
  v_balance integer;
  v_name text;
  v_host uuid;
  v_price integer;
  v_share integer;
begin
  if v_sender is null then
    raise exception 'Sign in to send a gift.';
  end if;

  select c.gold into v_price from public.voz_gift_catalog c where c.key = p_gift_key;
  if v_price is null then
    raise exception 'Unknown gift.';
  end if;

  select r.owner_id into v_host from public.rooms r where r.id = p_room_id and r.is_live;
  if v_host is null then
    raise exception 'This room is no longer live.';
  end if;

  select p.gold, coalesce(p.display_name, p.username, 'Guest')
    into v_balance, v_name
  from public.profiles p
  where p.id = v_sender
  for update;

  if v_balance is null then
    raise exception 'Profile not found.';
  end if;
  if v_balance < v_price then
    raise exception 'Not enough Gold. Watch a free ad to earn Gold.';
  end if;

  update public.profiles set gold = gold - v_price where id = v_sender;

  insert into public.gifts (room_id, from_user, from_name, to_user, gift_key, gold)
  values (p_room_id, v_sender, v_name, v_host, p_gift_key, v_price);

  v_share := floor(v_price * 0.7);
  update public.profiles set earnings_gold = earnings_gold + v_share where id = v_host;

  update public.rooms
     set gift_gold = gift_gold + v_price,
         last_gift_at = now()
   where id = p_room_id;

  return query select v_balance - v_price;
end;
$$;

-- Rewarded ad: +2 Gold, maximum 10 per day
create or replace function public.voz_claim_ad_gold()
returns table (gold integer, awarded integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_today integer;
  v_reward constant integer := 2;
  v_balance integer;
begin
  if v_user is null then
    raise exception 'Sign in first.';
  end if;

  select count(*) into v_today
  from public.ad_views
  where user_id = v_user and day = current_date;

  if v_today >= 10 then
    raise exception 'Daily limit reached (10 ads per day). Come back tomorrow.';
  end if;

  insert into public.ad_views (user_id, day) values (v_user, current_date);

  update public.profiles set gold = gold + v_reward
   where id = v_user
  returning profiles.gold into v_balance;

  return query select v_balance, v_reward;
end;
$$;

-- Likes: idempotent toggle that keeps the counter in sync
create or replace function public.voz_toggle_video_like(p_video_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to like a video.';
  end if;

  if exists (select 1 from public.video_likes where video_id = p_video_id and user_id = v_user) then
    delete from public.video_likes where video_id = p_video_id and user_id = v_user;
    update public.videos set likes = greatest(0, likes - 1) where id = p_video_id;
  else
    insert into public.video_likes (video_id, user_id) values (p_video_id, v_user);
    update public.videos set likes = likes + 1 where id = p_video_id;
  end if;
end;
$$;

create or replace function public.voz_toggle_entry_like(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in to vote.';
  end if;

  if exists (select 1 from public.challenge_likes where entry_id = p_entry_id and user_id = v_user) then
    delete from public.challenge_likes where entry_id = p_entry_id and user_id = v_user;
    update public.challenge_entries set likes = greatest(0, likes - 1) where id = p_entry_id;
  else
    insert into public.challenge_likes (entry_id, user_id) values (p_entry_id, v_user);
    update public.challenge_entries set likes = likes + 1 where id = p_entry_id;
  end if;
end;
$$;

-- Voice entries: only the owner can attach a recording, and only in their folder
create or replace function public.voz_set_entry_audio(p_entry_id uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in first.';
  end if;
  if p_path is null or left(p_path, char_length(v_user::text) + 1) <> v_user::text || '/' then
    raise exception 'Invalid recording path.';
  end if;

  update public.challenge_entries
     set audio_path = p_path
   where id = p_entry_id and user_id = v_user;

  if not found then
    raise exception 'Entry not found.';
  end if;
end;
$$;

-- Only signed-in users may call these; anonymous visitors cannot.
revoke all on function public.voz_send_gift(uuid, text) from public, anon;
revoke all on function public.voz_claim_ad_gold() from public, anon;
revoke all on function public.voz_toggle_video_like(uuid) from public, anon;
revoke all on function public.voz_toggle_entry_like(uuid) from public, anon;
revoke all on function public.voz_set_entry_audio(uuid, text) from public, anon;

grant execute on function public.voz_send_gift(uuid, text) to authenticated;
grant execute on function public.voz_claim_ad_gold() to authenticated;
grant execute on function public.voz_toggle_video_like(uuid) to authenticated;
grant execute on function public.voz_toggle_entry_like(uuid) to authenticated;
grant execute on function public.voz_set_entry_audio(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. PRIVATE STORAGE — videos, posters (images), avatars (images), voice
-- All buckets are private: files are read through short-lived signed URLs.
-- Each user can only create/replace/delete files inside their own <uid>/ folder.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('videos',  'videos',  false, 104857600, array['video/mp4','video/webm','video/quicktime','video/x-m4v']),
  ('posters', 'posters', false,   5242880, array['image/jpeg','image/png','image/webp']),
  ('avatars', 'avatars', false,   5242880, array['image/jpeg','image/png','image/webp']),
  ('voice',   'voice',   false,  26214400, array['audio/webm','audio/mpeg','audio/mp4','audio/ogg','audio/wav','audio/x-m4a'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

do $$
declare
  b text;
begin
  foreach b in array array['videos', 'posters', 'avatars', 'voice'] loop
    -- read: signed-in users only (needed to mint signed URLs)
    execute format('drop policy if exists %I on storage.objects', 'voz_' || b || '_read');
    execute format(
      'create policy %I on storage.objects for select to authenticated using (bucket_id = %L)',
      'voz_' || b || '_read', b);

    -- upload into your own folder
    execute format('drop policy if exists %I on storage.objects', 'voz_' || b || '_upload_own');
    execute format(
      'create policy %I on storage.objects for insert to authenticated with check (bucket_id = %L and auth.uid()::text = (storage.foldername(name))[1])',
      'voz_' || b || '_upload_own', b);

    -- replace your own files
    execute format('drop policy if exists %I on storage.objects', 'voz_' || b || '_update_own');
    execute format(
      'create policy %I on storage.objects for update to authenticated using (bucket_id = %L and auth.uid()::text = (storage.foldername(name))[1])',
      'voz_' || b || '_update_own', b);

    -- delete your own files
    execute format('drop policy if exists %I on storage.objects', 'voz_' || b || '_delete_own');
    execute format(
      'create policy %I on storage.objects for delete to authenticated using (bucket_id = %L and auth.uid()::text = (storage.foldername(name))[1])',
      'voz_' || b || '_delete_own', b);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. REALTIME — live chat, presence, gifts and new videos
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'messages', 'room_participants', 'gifts', 'rooms', 'videos', 'challenge_entries'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception
      when duplicate_object then null;
      when others then null;
    end;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. STARTER CHALLENGES (only when the table is still empty)
-- ---------------------------------------------------------------------------

insert into public.challenges (title, description, country, prize_gold, ends_at)
select * from (values
  ('Afrobeats Voice Challenge', 'Sing 30 seconds of any Afrobeats song. Most votes wins the Gold.', 'NG', 100, now() + interval '10 days'),
  ('Global Talent Mic', 'Any language, any style. Show the world your voice.', 'WORLDWIDE', 200, now() + interval '20 days')
) as seed(title, description, country, prize_gold, ends_at)
where not exists (select 1 from public.challenges);

-- ============================================================================
-- DONE. Next: Settings → Environment variables in AppJet
--   SUPABASE_URL       = https://<project-ref>.supabase.co
--   SUPABASE_ANON_KEY  = the "anon public" key from Project Settings → API
-- Then set Authentication → Providers → Email, and (for quick testing)
-- turn OFF "Confirm email".
-- ============================================================================
