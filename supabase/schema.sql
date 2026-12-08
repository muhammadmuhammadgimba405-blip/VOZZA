-- ============================================================================
-- VOZZA — Supabase schema
-- Run this whole file once in Supabase Studio → SQL Editor → New query → Run.
-- Safe to re-run: tables/policies use IF NOT EXISTS / DROP POLICY IF EXISTS.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Tables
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
  public_url text not null,
  poster_url text,
  likes integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists videos_country_idx on public.videos (country, created_at desc);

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

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_participants enable row level security;
alter table public.messages enable row level security;
alter table public.gifts enable row level security;
alter table public.videos enable row level security;
alter table public.video_likes enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_entries enable row level security;
alter table public.challenge_likes enable row level security;
alter table public.ad_views enable row level security;

-- profiles
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (true);

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles for insert with check (auth.uid() = id);

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- rooms
drop policy if exists rooms_read on public.rooms;
create policy rooms_read on public.rooms for select using (true);

drop policy if exists rooms_insert_self on public.rooms;
create policy rooms_insert_self on public.rooms for insert with check (auth.uid() = owner_id);

drop policy if exists rooms_update_host on public.rooms;
create policy rooms_update_host on public.rooms for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- participants: everyone can see, you manage yourself, the host manages the room
drop policy if exists participants_read on public.room_participants;
create policy participants_read on public.room_participants for select using (true);

drop policy if exists participants_insert_self on public.room_participants;
create policy participants_insert_self on public.room_participants for insert with check (auth.uid() = user_id);

drop policy if exists participants_update_self on public.room_participants;
create policy participants_update_self on public.room_participants for update using (auth.uid() = user_id);

drop policy if exists participants_host_manage on public.room_participants;
create policy participants_host_manage on public.room_participants for update
  using (exists (select 1 from public.rooms r where r.id = room_id and r.owner_id = auth.uid()));

drop policy if exists participants_host_delete on public.room_participants;
create policy participants_host_delete on public.room_participants for delete
  using (exists (select 1 from public.rooms r where r.id = room_id and r.owner_id = auth.uid()));

-- messages: public read so chat history stays available, write as yourself
drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select using (true);

drop policy if exists messages_insert_self on public.messages;
create policy messages_insert_self on public.messages for insert with check (auth.uid() = user_id);

-- gifts are written through the voz_send_gift function only
drop policy if exists gifts_read on public.gifts;
create policy gifts_read on public.gifts for select using (true);

drop policy if exists gifts_insert_self on public.gifts;
create policy gifts_insert_self on public.gifts for insert with check (auth.uid() = from_user);

-- videos
drop policy if exists videos_read on public.videos;
create policy videos_read on public.videos for select using (true);

drop policy if exists videos_insert_self on public.videos;
create policy videos_insert_self on public.videos for insert with check (auth.uid() = user_id);

drop policy if exists videos_update_self on public.videos;
create policy videos_update_self on public.videos for update using (auth.uid() = user_id);

drop policy if exists videos_delete_self on public.videos;
create policy videos_delete_self on public.videos for delete using (auth.uid() = user_id);

-- video likes
drop policy if exists video_likes_read on public.video_likes;
create policy video_likes_read on public.video_likes for select using (true);

drop policy if exists video_likes_insert_self on public.video_likes;
create policy video_likes_insert_self on public.video_likes for insert with check (auth.uid() = user_id);

drop policy if exists video_likes_delete_self on public.video_likes;
create policy video_likes_delete_self on public.video_likes for delete using (auth.uid() = user_id);

-- challenges
drop policy if exists challenges_read on public.challenges;
create policy challenges_read on public.challenges for select using (true);

drop policy if exists challenges_insert_auth on public.challenges;
create policy challenges_insert_auth on public.challenges for insert with check (auth.uid() is not null);

drop policy if exists entries_read on public.challenge_entries;
create policy entries_read on public.challenge_entries for select using (true);

drop policy if exists entries_insert_self on public.challenge_entries;
create policy entries_insert_self on public.challenge_entries for insert with check (auth.uid() = user_id);

drop policy if exists entries_update_self on public.challenge_entries;
create policy entries_update_self on public.challenge_entries for update using (auth.uid() = user_id);

drop policy if exists entry_likes_read on public.challenge_likes;
create policy entry_likes_read on public.challenge_likes for select using (true);

drop policy if exists entry_likes_insert_self on public.challenge_likes;
create policy entry_likes_insert_self on public.challenge_likes for insert with check (auth.uid() = user_id);

drop policy if exists entry_likes_delete_self on public.challenge_likes;
create policy entry_likes_delete_self on public.challenge_likes for delete using (auth.uid() = user_id);

-- ad views are only written by the voz_claim_ad_gold function
drop policy if exists ad_views_read_self on public.ad_views;
create policy ad_views_read_self on public.ad_views for select using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Profile bootstrap: every new auth user gets a VOZZA profile with 50 Gold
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
-- Gifts: deduct Gold, credit the host 70%, record the gift
-- ---------------------------------------------------------------------------

create or replace function public.voz_send_gift(
  p_room_id uuid,
  p_to_user uuid,
  p_gift_key text,
  p_gold integer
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
  v_share integer;
begin
  if v_sender is null then
    raise exception 'Sign in to send a gift.';
  end if;
  if p_gold is null or p_gold <= 0 then
    raise exception 'Invalid gift.';
  end if;

  select p.gold, p.display_name into v_balance, v_name
  from public.profiles p
  where p.id = v_sender
  for update;

  if v_balance is null then
    raise exception 'Profile not found.';
  end if;
  if v_balance < p_gold then
    raise exception 'Not enough Gold. Watch a free ad to earn Gold.';
  end if;

  update public.profiles set gold = gold - p_gold where id = v_sender;

  insert into public.gifts (room_id, from_user, from_name, to_user, gift_key, gold)
  values (p_room_id, v_sender, coalesce(v_name, 'Guest'), p_to_user, p_gift_key, p_gold);

  select r.owner_id into v_host from public.rooms r where r.id = p_room_id;
  v_share := floor(p_gold * 0.7);
  if v_host is not null then
    update public.profiles
      set earnings_gold = earnings_gold + v_share
      where id = v_host;
  end if;

  update public.rooms
    set gift_gold = gift_gold + p_gold,
        last_gift_at = now()
    where id = p_room_id;

  return query select (v_balance - p_gold);
end;
$$;

-- ---------------------------------------------------------------------------
-- Rewarded ad: 2 free Gold, max 10 per day
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Likes (idempotent toggle, keeps the counter in sync)
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Storage: public "videos" bucket, users upload into their own folder
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', true, 104857600, array['video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update
  set public = true,
      file_size_limit = 104857600,
      allowed_mime_types = array['video/mp4', 'video/webm', 'video/quicktime'];

drop policy if exists voz_videos_read on storage.objects;
create policy voz_videos_read on storage.objects for select
  using (bucket_id = 'videos');

drop policy if exists voz_videos_upload_own on storage.objects;
create policy voz_videos_upload_own on storage.objects for insert
  with check (bucket_id = 'videos' and auth.uid()::text = (storage.foldername(name))[1]);

drop policy if exists voz_videos_delete_own on storage.objects;
create policy voz_videos_delete_own on storage.objects for delete
  using (bucket_id = 'videos' and auth.uid()::text = (storage.foldername(name))[1]);

-- ---------------------------------------------------------------------------
-- Realtime for live rooms
-- ---------------------------------------------------------------------------

do $$
begin
  begin
    alter publication supabase_realtime add table public.messages;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.room_participants;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.gifts;
  exception when duplicate_object then null;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Starter challenges (only when the table is empty)
-- ---------------------------------------------------------------------------

insert into public.challenges (title, description, country, prize_gold, ends_at)
select * from (values
  ('Afrobeats Voice Challenge', 'Sing 30 seconds of any Afrobeats song. Most votes wins the Gold.', 'NG', 100, now() + interval '10 days'),
  ('Global Talent Mic', 'Any language, any style. Show the world your voice.', 'WORLDWIDE', 200, now() + interval '20 days')
) as seed(title, description, country, prize_gold, ends_at)
where not exists (select 1 from public.challenges);
