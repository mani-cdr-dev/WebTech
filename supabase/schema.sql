-- =============================================================================
-- webTcinema (webTweb) Supabase Schema: Auth, Student Roster Verification & Sync
-- Run this script in Supabase Dashboard -> SQL Editor.
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Faculty-managed Student Verification Roster
-- Keeps student emails/IDs private (RLS enabled; no public SELECT policy).
create table if not exists public.allowed_students (
  id uuid primary key default gen_random_uuid(),
  roll_no integer,
  student_id text not null unique,
  email text unique,
  full_name text not null,
  batch text,
  section text,
  is_active boolean not null default true,
  claimed_by uuid references auth.users(id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint allowed_students_id_not_blank check (length(trim(student_id)) > 0)
);

alter table public.allowed_students
  add column if not exists roll_no integer;

create index if not exists idx_allowed_students_email_lower
  on public.allowed_students (lower(email))
  where email is not null;

create index if not exists idx_allowed_students_student_id_upper
  on public.allowed_students (upper(trim(student_id)));

-- 2. Authenticated Student Profiles
create table if not exists public.student_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  student_id text unique,
  batch text,
  section text,
  is_verified boolean not null default false,
  verified_via text check (verified_via in ('email_match', 'student_id_match', 'manual')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Cloud-Synced Student Progress (mirrors src/lib/state.js schema)
create table if not exists public.student_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version integer not null default 1,
  xp integer not null default 0 check (xp >= 0),
  streak integer not null default 0 check (streak >= 0),
  last_active_date text,
  sound_enabled boolean not null default false,
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  badges jsonb not null default '[]'::jsonb,
  stats jsonb not null default '{}'::jsonb,
  modules jsonb not null default '{}'::jsonb,
  client_updated_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- =============================================================================
-- Helper Triggers & Functions
-- =============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_student_profiles_updated_at on public.student_profiles;
create trigger trg_student_profiles_updated_at
  before update on public.student_profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_student_progress_updated_at on public.student_progress;
create trigger trg_student_progress_updated_at
  before update on public.student_progress
  for each row execute function public.set_updated_at();

-- Helper used by RLS policies to confirm the signed-in user is verified
create or replace function public.is_verified_student(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.student_profiles p
    where p.id = uid
      and p.is_verified = true
  );
$$;

-- Automatically create student_profiles row on signup & auto-verify by Google email
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_name text;
  v_avatar text;
  v_roster public.allowed_students%rowtype;
begin
  v_email := coalesce(new.email, '');
  v_name := coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    split_part(v_email, '@', 1)
  );
  v_avatar := new.raw_user_meta_data ->> 'avatar_url';

  select * into v_roster
  from public.allowed_students
  where email is not null
    and lower(btrim(email, E' \t\r\n')) = lower(btrim(v_email, E' \t\r\n'))
    and is_active is distinct from false
    and (claimed_by is null or claimed_by = new.id)
  limit 1;

  if found then
    update public.allowed_students
    set claimed_by = new.id,
        claimed_at = coalesce(claimed_at, now())
    where id = v_roster.id;

    insert into public.student_profiles (
      id, email, full_name, avatar_url, student_id, batch, section,
      is_verified, verified_via, verified_at
    )
    values (
      new.id, v_email, coalesce(nullif(v_roster.full_name, ''), v_name), v_avatar,
      v_roster.student_id, v_roster.batch, v_roster.section,
      true, 'email_match', now()
    )
    on conflict (id) do update
      set email = excluded.email,
          avatar_url = coalesce(excluded.avatar_url, public.student_profiles.avatar_url),
          student_id = coalesce(public.student_profiles.student_id, excluded.student_id),
          is_verified = true,
          verified_via = coalesce(public.student_profiles.verified_via, 'email_match'),
          verified_at = coalesce(public.student_profiles.verified_at, now());
  else
    insert into public.student_profiles (id, email, full_name, avatar_url)
    values (new.id, v_email, v_name, v_avatar)
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- RPC: Verify signed-in user by Google email OR Student ID against allowed_students
create or replace function public.verify_student_account(p_student_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_avatar text;
  v_profile public.student_profiles%rowtype;
  v_roster public.allowed_students%rowtype;
  v_norm_id text := upper(trim(coalesce(p_student_id, '')));
begin
  if v_uid is null then
    return jsonb_build_object('verified', false, 'reason', 'not_authenticated');
  end if;

  select u.email,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', split_part(u.email, '@', 1)),
         u.raw_user_meta_data ->> 'avatar_url'
  into v_email, v_name, v_avatar
  from auth.users u
  where u.id = v_uid;

  -- Ensure profile row exists even if user signed up before schema ran
  insert into public.student_profiles (id, email, full_name, avatar_url)
  values (v_uid, coalesce(v_email, ''), v_name, v_avatar)
  on conflict (id) do nothing;

  select * into v_profile
  from public.student_profiles
  where id = v_uid;

  if v_profile.is_verified then
    return jsonb_build_object(
      'verified', true,
      'profile', to_jsonb(v_profile)
    );
  end if;

  -- 1. Try matching Google account email against allowed_students
  select * into v_roster
  from public.allowed_students
  where email is not null
    and lower(btrim(email, E' \t\r\n')) = lower(btrim(coalesce(v_email, ''), E' \t\r\n'))
    and is_active is distinct from false
  limit 1;

  if found then
    if v_roster.claimed_by is not null and v_roster.claimed_by <> v_uid then
      return jsonb_build_object('verified', false, 'reason', 'already_claimed');
    end if;

    update public.allowed_students
    set claimed_by = v_uid,
        claimed_at = coalesce(claimed_at, now())
    where id = v_roster.id;

    update public.student_profiles
    set full_name = coalesce(nullif(v_roster.full_name, ''), full_name),
        student_id = v_roster.student_id,
        batch = v_roster.batch,
        section = v_roster.section,
        is_verified = true,
        verified_via = 'email_match',
        verified_at = now()
    where id = v_uid
    returning * into v_profile;

    return jsonb_build_object('verified', true, 'profile', to_jsonb(v_profile));
  end if;

  -- 2. Try matching Student ID / Roll Number entered by student
  if v_norm_id = '' then
    return jsonb_build_object('verified', false, 'reason', 'student_id_required', 'profile', to_jsonb(v_profile));
  end if;

  select * into v_roster
  from public.allowed_students
  where upper(btrim(student_id, E' \t\r\n')) = v_norm_id
    and is_active is distinct from false
  limit 1;

  if not found then
    return jsonb_build_object('verified', false, 'reason', 'not_found', 'profile', to_jsonb(v_profile));
  end if;

  if v_roster.claimed_by is not null and v_roster.claimed_by <> v_uid then
    return jsonb_build_object('verified', false, 'reason', 'already_claimed', 'profile', to_jsonb(v_profile));
  end if;

  -- If the roster specifies an institutional email, enforce it matches the Google login
  if v_roster.email is not null and length(trim(v_roster.email)) > 0
     and lower(trim(v_roster.email)) <> lower(trim(coalesce(v_email, ''))) then
    return jsonb_build_object('verified', false, 'reason', 'email_mismatch', 'profile', to_jsonb(v_profile));
  end if;

  update public.allowed_students
  set claimed_by = v_uid,
      claimed_at = coalesce(claimed_at, now()),
      email = coalesce(email, v_email)
  where id = v_roster.id;

  update public.student_profiles
  set full_name = coalesce(nullif(v_roster.full_name, ''), full_name),
      student_id = v_roster.student_id,
      batch = v_roster.batch,
      section = v_roster.section,
      is_verified = true,
      verified_via = 'student_id_match',
      verified_at = now()
  where id = v_uid
  returning * into v_profile;

  return jsonb_build_object('verified', true, 'profile', to_jsonb(v_profile));
end;
$$;

grant execute on function public.verify_student_account(text) to authenticated;
grant execute on function public.is_verified_student(uuid) to authenticated;

-- =============================================================================
-- Row Level Security (RLS)
-- =============================================================================

alter table public.allowed_students enable row level security;
alter table public.student_profiles enable row level security;
alter table public.student_progress enable row level security;

grant select, insert on public.student_profiles to authenticated;
grant select, insert, update on public.student_progress to authenticated;

-- allowed_students: NO client select/insert/update/delete policies (managed in SQL Editor / service_role only)

-- student_profiles: Users can read their own profile; verification fields cannot be forged directly
drop policy if exists "Students read own profile" on public.student_profiles;
create policy "Students read own profile"
  on public.student_profiles
  for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Students insert own unverified profile" on public.student_profiles;
create policy "Students insert own unverified profile"
  on public.student_profiles
  for insert
  to authenticated
  with check (
    auth.uid() = id
    and is_verified = false
    and verified_via is null
    and verified_at is null
  );

-- Prevent users from modifying verification columns directly from client
revoke update on public.student_profiles from authenticated;
grant update (full_name, avatar_url) on public.student_profiles to authenticated;

drop policy if exists "Students update own display profile" on public.student_profiles;
create policy "Students update own display profile"
  on public.student_profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- student_progress: Only verified students can read/write their own progress
drop policy if exists "Verified students read own progress" on public.student_progress;
create policy "Verified students read own progress"
  on public.student_progress
  for select
  to authenticated
  using (auth.uid() = user_id and public.is_verified_student(auth.uid()));

drop policy if exists "Verified students insert own progress" on public.student_progress;
create policy "Verified students insert own progress"
  on public.student_progress
  for insert
  to authenticated
  with check (auth.uid() = user_id and public.is_verified_student(auth.uid()));

drop policy if exists "Verified students update own progress" on public.student_progress;
create policy "Verified students update own progress"
  on public.student_progress
  for update
  to authenticated
  using (auth.uid() = user_id and public.is_verified_student(auth.uid()))
  with check (auth.uid() = user_id and public.is_verified_student(auth.uid()));
