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

  -- Active faculty/admin emails never receive student verification/access
  if exists (
    select 1
    from public.faculty_members f
    where f.active = true
      and (f.user_id = v_uid or lower(btrim(f.email, E' \t\r\n')) = lower(btrim(coalesce(v_email, ''), E' \t\r\n')))
  ) then
    return jsonb_build_object('verified', false, 'reason', 'faculty_account_only');
  end if;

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
        claimed_at = coalesce(claimed_at, now()),
        first_login_at = coalesce(first_login_at, now()),
        last_login_at = now()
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

    insert into public.user_roles (user_id, email, role, verified)
    values (v_uid, coalesce(v_email, ''), 'student', true)
    on conflict (user_id) do update
      set email = excluded.email,
          role = 'student',
          verified = true;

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
      first_login_at = coalesce(first_login_at, now()),
      last_login_at = now(),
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

  insert into public.user_roles (user_id, email, role, verified)
  values (v_uid, coalesce(v_email, ''), 'student', true)
  on conflict (user_id) do update
    set email = excluded.email,
        role = 'student',
        verified = true;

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

-- =============================================================================
-- Faculty Dashboard, RBAC, Telemetry & Google Sheets Extensions
-- =============================================================================

-- 4. Classes
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  year text not null default 'E2',
  section text not null default 'CSE',
  term text not null default '2026-27',
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_classes_updated_at on public.classes;
create trigger trg_classes_updated_at
  before update on public.classes
  for each row execute function public.set_updated_at();

-- Extend allowed_students with class/status/login tracking
alter table public.allowed_students
  add column if not exists class_id uuid references public.classes(id) on delete set null,
  add column if not exists status text not null default 'active',
  add column if not exists import_id uuid,
  add column if not exists first_login_at timestamptz,
  add column if not exists last_login_at timestamptz,
  add column if not exists consent_at timestamptz;

do $$
declare
  v_default_class_id uuid;
begin
  select id into v_default_class_id from public.classes limit 1;
  if v_default_class_id is null then
    insert into public.classes (name, year, section, term, archived)
    values ('N23 CSE', 'E2', 'CSE', '2026-27', false)
    returning id into v_default_class_id;
  end if;
  update public.allowed_students
  set class_id = v_default_class_id
  where class_id is null;
end $$;

-- 5. Authorized Faculty & Admins
create table if not exists public.faculty_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  email text not null unique,
  full_name text not null,
  role text not null default 'faculty' check (role in ('admin', 'faculty')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_faculty_members_updated_at on public.faculty_members;
create trigger trg_faculty_members_updated_at
  before update on public.faculty_members
  for each row execute function public.set_updated_at();

-- Provision initial Admin account
insert into public.faculty_members (email, full_name, role, active)
values ('vasuch9959@rguktn.ac.in', 'Vasu', 'admin', true)
on conflict (email) do update
  set role = 'admin',
      active = true;

-- 6. Persistent User Role Selection
create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'faculty', 'student')),
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_roles_updated_at on public.user_roles;
create trigger trg_user_roles_updated_at
  before update on public.user_roles
  for each row execute function public.set_updated_at();

-- Backfill existing verified students so they keep their Student role seamlessly
insert into public.user_roles (user_id, email, role, verified)
select id, email, 'student', true
from public.student_profiles
where is_verified = true
  and not exists (
    select 1 from public.faculty_members f
    where f.active = true
      and lower(btrim(f.email, E' \t\r\n')) = lower(btrim(public.student_profiles.email, E' \t\r\n'))
  )
on conflict (user_id) do nothing;

-- Ensure active faculty accounts never retain a student role
update public.user_roles ur
set role = f.role,
    verified = true
from public.faculty_members f
where f.active = true
  and lower(btrim(ur.email, E' \t\r\n')) = lower(btrim(f.email, E' \t\r\n'))
  and (ur.role is distinct from f.role or ur.verified is not true);

-- 7. Roster Imports
create table if not exists public.roster_imports (
  id uuid primary key default gen_random_uuid(),
  class_id uuid references public.classes(id) on delete set null,
  filename text not null,
  by_user uuid references auth.users(id) on delete set null,
  by_email text not null,
  summary jsonb not null default '{}'::jsonb,
  affected_student_ids jsonb not null default '[]'::jsonb,
  undo_snapshot jsonb not null default '[]'::jsonb,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);

-- 8. Tasks & Completions
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  instructions text not null default '',
  task_date date not null default ((now() at time zone 'Asia/Kolkata')::date),
  opens_at timestamptz not null,
  due_at timestamptz not null,
  allow_late boolean not null default true,
  published boolean not null default true,
  closed_early boolean not null default false,
  class_ids uuid[] not null default '{}',
  rule jsonb not null,
  created_by uuid references auth.users(id) on delete set null,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_tasks_updated_at on public.tasks;
create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

create table if not exists public.task_completions (
  task_id uuid not null references public.tasks(id) on delete cascade,
  student_id uuid not null references public.allowed_students(id) on delete cascade,
  completed_at timestamptz not null default now(),
  late boolean not null default false,
  snapshot jsonb not null default '{}'::jsonb,
  override_by text,
  override_reason text,
  primary key (task_id, student_id)
);

-- 9. Student Telemetry (Appendix L)
create table if not exists public.student_attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.allowed_students(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  class_id uuid references public.classes(id) on delete set null,
  client_event_id text unique,
  module text not null,
  scene text not null,
  challenge_id text not null,
  mode text not null default 'practice',
  correct boolean not null default true,
  take_no integer not null default 1,
  hints_used integer not null default 0,
  xp_awarded integer not null default 0,
  duration_ms integer not null default 0,
  occurred_at timestamptz not null default now()
);

create index if not exists idx_student_attempts_student_time
  on public.student_attempts (student_id, occurred_at desc);
create index if not exists idx_student_attempts_class_time
  on public.student_attempts (class_id, occurred_at desc);

create table if not exists public.student_scene_progress (
  student_id uuid not null references public.allowed_students(id) on delete cascade,
  module text not null,
  scene text not null,
  stars integer not null default 0 check (stars between 0 and 3),
  best_xp integer not null default 0,
  completed_at timestamptz not null default now(),
  primary key (student_id, module, scene)
);

create table if not exists public.student_activity_days (
  student_id uuid not null references public.allowed_students(id) on delete cascade,
  day date not null,
  active_seconds integer not null default 0,
  attempts_count integer not null default 0,
  primary key (student_id, day)
);

create table if not exists public.student_notes (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.allowed_students(id) on delete cascade,
  author_email text not null,
  note text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.integrity_dismissals (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.allowed_students(id) on delete cascade,
  flag_key text not null,
  dismissed_by text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.marks_snapshots (
  id uuid primary key default gen_random_uuid(),
  class_id uuid references public.classes(id) on delete set null,
  title text not null,
  period_from date not null,
  period_to date not null,
  rubric jsonb not null,
  rows jsonb not null,
  locked_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  allowed_domain text not null default 'rguktn.ac.in',
  domain_exceptions text[] not null default '{}',
  timezone text not null default 'Asia/Kolkata',
  inactivity_days integer not null default 3,
  at_risk_thresholds jsonb not null default '{"inactiveDays":3,"minTaskCompletionRate":0.5,"minAccuracy":0.5,"maxHintsPerAttempt":1.5,"missedConsecutiveTasks":3}'::jsonb,
  integrity_thresholds jsonb not null default '{"fastSolveMs":1500,"fastSolveCountPerDay":5,"uniformStreakCount":10,"uniformVarianceMs":100,"burstCorrectCount":60,"burstWindowMinutes":5}'::jsonb,
  leaderboard_visible boolean not null default false,
  idle_signout_minutes integer not null default 0,
  marks_rubric jsonb not null default '{"taskCompletion":40,"accuracy":30,"consistency":20,"independence":10}'::jsonb,
  auto_refresh_seconds integer not null default 30,
  google_sheets_config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  by_user uuid references auth.users(id) on delete set null,
  by_email text not null,
  action text not null,
  target text not null default '',
  details jsonb not null default '{}'::jsonb
);

create index if not exists idx_audit_logs_at on public.audit_logs (at desc);

-- =============================================================================
-- RBAC Helper Functions & RPCs
-- =============================================================================

create or replace function public.is_faculty_or_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_members f
    join auth.users u on u.id = uid
    where f.active = true
      and (
        f.user_id = uid
        or lower(btrim(f.email, E' \t\r\n')) = lower(btrim(coalesce(u.email, ''), E' \t\r\n'))
      )
  );
$$;

create or replace function public.is_admin_user(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.faculty_members f
    join auth.users u on u.id = uid
    where f.active = true
      and f.role = 'admin'
      and (
        f.user_id = uid
        or lower(btrim(f.email, E' \t\r\n')) = lower(btrim(coalesce(u.email, ''), E' \t\r\n'))
      )
  );
$$;

create or replace function public.my_roster_student_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select a.id
  from public.allowed_students a
  join public.student_profiles p on upper(btrim(p.student_id, E' \t\r\n')) = upper(btrim(a.student_id, E' \t\r\n'))
  where p.id = auth.uid()
    and p.is_verified = true
  limit 1;
$$;

create or replace function public.get_my_access_state()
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
  v_role_row public.user_roles%rowtype;
  v_faculty public.faculty_members%rowtype;
  v_profile public.student_profiles%rowtype;
  v_roster_id uuid;
begin
  if v_uid is null then
    return jsonb_build_object('authenticated', false, 'role', 'none', 'assigned', false, 'verified', false);
  end if;

  select u.email,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', split_part(u.email, '@', 1)),
         u.raw_user_meta_data ->> 'avatar_url'
  into v_email, v_name, v_avatar
  from auth.users u
  where u.id = v_uid;

  select * into v_role_row from public.user_roles where user_id = v_uid;
  select * into v_faculty
  from public.faculty_members
  where active = true
    and (user_id = v_uid or lower(btrim(email, E' \t\r\n')) = lower(btrim(coalesce(v_email, ''), E' \t\r\n')))
  limit 1;

  select * into v_profile from public.student_profiles where id = v_uid;

  -- Authorized active Faculty/Admin emails are automatically provisioned directly to the Faculty Dashboard
  -- without prompting for role selection or granting student view
  if v_faculty.id is not null then
    update public.faculty_members
    set user_id = coalesce(user_id, v_uid)
    where id = v_faculty.id;

    insert into public.user_roles (user_id, email, role, verified)
    values (v_uid, coalesce(v_email, v_faculty.email), v_faculty.role, true)
    on conflict (user_id) do update
      set email = excluded.email,
          role = excluded.role,
          verified = true;

    if v_role_row.user_id is null or v_role_row.role not in ('admin', 'faculty') then
      insert into public.audit_logs (by_user, by_email, action, target, details)
      values (v_uid, coalesce(v_email, v_faculty.email), 'faculty_role_activated', v_faculty.email, jsonb_build_object('role', v_faculty.role, 'auto', true));
    end if;

    return jsonb_build_object(
      'authenticated', true,
      'email', v_email,
      'name', coalesce(nullif(v_faculty.full_name, ''), v_name),
      'avatar_url', v_avatar,
      'assigned', true,
      'role', v_faculty.role,
      'verified', true,
      'faculty', to_jsonb(v_faculty)
    );
  end if;

  -- If user previously held Faculty/Admin role but was deactivated or removed, deny dashboard access
  if v_role_row.user_id is not null and v_role_row.role in ('admin', 'faculty') then
    return jsonb_build_object(
      'authenticated', true,
      'email', v_email,
      'name', v_name,
      'avatar_url', v_avatar,
      'assigned', true,
      'role', 'none',
      'verified', false,
      'reason', 'faculty_revoked'
    );
  end if;

  -- Existing student role
  if v_role_row.user_id is not null and v_role_row.role = 'student' then
    v_roster_id := public.my_roster_student_id();
    return jsonb_build_object(
      'authenticated', true,
      'email', v_email,
      'name', coalesce(nullif(v_profile.full_name, ''), v_name),
      'avatar_url', v_avatar,
      'assigned', true,
      'role', 'student',
      'verified', coalesce(v_profile.is_verified, false),
      'profile', case when v_profile.id is not null then to_jsonb(v_profile) else null end,
      'roster_student_id', v_roster_id
    );
  end if;

  -- First-time user: role not yet selected
  return jsonb_build_object(
    'authenticated', true,
    'email', v_email,
    'name', v_name,
    'avatar_url', v_avatar,
    'assigned', false,
    'role', null,
    'verified', false,
    'profile', case when v_profile.id is not null then to_jsonb(v_profile) else null end
  );
end;
$$;

create or replace function public.select_user_role(p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_faculty public.faculty_members%rowtype;
  v_verify jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'not_authenticated');
  end if;

  select u.email,
         coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', split_part(u.email, '@', 1))
  into v_email, v_name
  from auth.users u
  where u.id = v_uid;

  if lower(trim(coalesce(p_role, ''))) = 'faculty' then
    select * into v_faculty
    from public.faculty_members
    where active = true
      and (user_id = v_uid or lower(btrim(email, E' \t\r\n')) = lower(btrim(coalesce(v_email, ''), E' \t\r\n')))
    limit 1;

    if not found then
      return jsonb_build_object(
        'ok', false,
        'role', 'none',
        'reason', 'not_authorized_faculty',
        'message', 'Your Google account is not in the authorized faculty list. Please sign in with an authorized faculty email or choose Student.'
      );
    end if;

    update public.faculty_members
    set user_id = v_uid
    where id = v_faculty.id;

    insert into public.user_roles (user_id, email, role, verified)
    values (v_uid, v_email, v_faculty.role, true)
    on conflict (user_id) do update
      set email = excluded.email,
          role = excluded.role,
          verified = true;

    insert into public.audit_logs (by_user, by_email, action, target, details)
    values (v_uid, v_email, 'faculty_role_activated', v_faculty.email, jsonb_build_object('role', v_faculty.role));

    return jsonb_build_object(
      'ok', true,
      'role', v_faculty.role,
      'verified', true,
      'faculty', to_jsonb(v_faculty)
    );
  end if;

  if lower(trim(coalesce(p_role, ''))) = 'student' then
    select * into v_faculty
    from public.faculty_members
    where active = true
      and (user_id = v_uid or lower(btrim(email, E' \t\r\n')) = lower(btrim(coalesce(v_email, ''), E' \t\r\n')))
    limit 1;

    if found then
      return jsonb_build_object(
        'ok', false,
        'role', v_faculty.role,
        'reason', 'faculty_account_only',
        'message', 'This account is registered as Faculty and redirects directly to the Faculty Dashboard.'
      );
    end if;

    insert into public.user_roles (user_id, email, role, verified)
    values (v_uid, coalesce(v_email, ''), 'student', false)
    on conflict (user_id) do update
      set email = excluded.email,
          role = 'student';

    v_verify := public.verify_student_account(null);
    return jsonb_build_object(
      'ok', true,
      'role', 'student',
      'verified', coalesce((v_verify ->> 'verified')::boolean, false),
      'reason', v_verify ->> 'reason',
      'profile', v_verify -> 'profile'
    );
  end if;

  return jsonb_build_object('ok', false, 'reason', 'invalid_role');
end;
$$;

create or replace function public.record_student_login()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_roster_id uuid := public.my_roster_student_id();
begin
  if v_roster_id is not null then
    update public.allowed_students
    set first_login_at = coalesce(first_login_at, now()),
        last_login_at = now()
    where id = v_roster_id;
  end if;
end;
$$;

create or replace function public.record_student_heartbeat(p_seconds integer default 30)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_roster_id uuid := public.my_roster_student_id();
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_sec integer := greatest(0, least(300, coalesce(p_seconds, 30)));
begin
  if v_roster_id is null then
    return;
  end if;

  insert into public.student_activity_days (student_id, day, active_seconds, attempts_count)
  values (v_roster_id, v_day, v_sec, 0)
  on conflict (student_id, day) do update
    set active_seconds = public.student_activity_days.active_seconds + excluded.active_seconds;

  update public.allowed_students
  set last_login_at = now(),
      first_login_at = coalesce(first_login_at, now())
  where id = v_roster_id;
end;
$$;

create or replace function public.get_daily_task_sheet(
  p_date date default null,
  p_class_id uuid default null
)
returns table (
  task_date date,
  class_name text,
  task_id uuid,
  task_title text,
  due_at timestamptz,
  roll_no integer,
  student_id text,
  full_name text,
  email text,
  status text,
  completed_at timestamptz,
  late boolean,
  accuracy_pct numeric,
  attempts_count bigint,
  active_minutes numeric,
  xp_today bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with target_date as (
    select coalesce(p_date, (now() at time zone 'Asia/Kolkata')::date) as d
  ),
  active_tasks as (
    select t.*
    from public.tasks t, target_date td
    where t.published = true
      and t.task_date = td.d
      and (
        p_class_id is null
        or coalesce(array_length(t.class_ids, 1), 0) = 0
        or p_class_id = any(t.class_ids)
      )
  ),
  student_day_attempts as (
    select
      a.student_id,
      count(*) as attempts_count,
      coalesce(sum(a.xp_awarded), 0) as xp_today,
      case when count(*) > 0
        then round((count(*) filter (where a.correct))::numeric * 100.0 / count(*), 1)
        else 0
      end as accuracy_pct
    from public.student_attempts a, target_date td
    where (a.occurred_at at time zone 'Asia/Kolkata')::date = td.d
    group by a.student_id
  )
  select
    t.task_date,
    coalesce(c.name, 'Unassigned') as class_name,
    t.id as task_id,
    t.title as task_title,
    t.due_at,
    s.roll_no,
    s.student_id,
    s.full_name,
    coalesce(s.email, '') as email,
    case
      when tc.completed_at is not null and tc.late then 'Completed (Late)'
      when tc.completed_at is not null then 'Completed'
      when coalesce(sda.attempts_count, 0) > 0 then 'In Progress'
      else 'Not Started'
    end as status,
    tc.completed_at,
    coalesce(tc.late, false) as late,
    coalesce(sda.accuracy_pct, 0) as accuracy_pct,
    coalesce(sda.attempts_count, 0) as attempts_count,
    round(coalesce(ad.active_seconds, 0)::numeric / 60.0, 1) as active_minutes,
    coalesce(sda.xp_today, 0) as xp_today
  from active_tasks t
  join public.allowed_students s
    on s.status = 'active'
   and (coalesce(array_length(t.class_ids, 1), 0) = 0 or s.class_id = any(t.class_ids))
   and (p_class_id is null or s.class_id = p_class_id)
  left join public.classes c on c.id = s.class_id
  left join public.task_completions tc on tc.task_id = t.id and tc.student_id = s.id
  left join student_day_attempts sda on sda.student_id = s.id
  left join public.student_activity_days ad on ad.student_id = s.id and ad.day = t.task_date
  where public.is_faculty_or_admin(auth.uid())
  order by t.due_at asc, c.name asc, s.roll_no asc nulls last, s.student_id asc;
$$;

-- Token-authenticated Google Sheets feed (used by Apps Script in supabase/google_sheets_sync.gs)
create or replace function public.export_daily_sheets_feed(
  p_token text,
  p_date date default null,
  p_class_id uuid default null
)
returns table (
  task_date date,
  class_name text,
  task_id uuid,
  task_title text,
  due_at timestamptz,
  roll_no integer,
  student_id text,
  full_name text,
  email text,
  status text,
  completed_at timestamptz,
  late boolean,
  accuracy_pct numeric,
  attempts_count bigint,
  active_minutes numeric,
  xp_today bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_expected_token text;
begin
  select google_sheets_config ->> 'sync_token'
  into v_expected_token
  from public.app_settings
  where id = 1;

  if v_expected_token is null or length(v_expected_token) < 24 or p_token <> v_expected_token then
    raise exception 'Invalid or missing Google Sheets sync token';
  end if;

  return query
  with target_date as (
    select coalesce(p_date, (now() at time zone 'Asia/Kolkata')::date) as d
  ),
  active_tasks as (
    select t.*
    from public.tasks t, target_date td
    where t.published = true
      and t.task_date = td.d
      and (
        p_class_id is null
        or coalesce(array_length(t.class_ids, 1), 0) = 0
        or p_class_id = any(t.class_ids)
      )
  ),
  student_day_attempts as (
    select
      a.student_id,
      count(*) as attempts_count,
      coalesce(sum(a.xp_awarded), 0) as xp_today,
      case when count(*) > 0
        then round((count(*) filter (where a.correct))::numeric * 100.0 / count(*), 1)
        else 0
      end as accuracy_pct
    from public.student_attempts a, target_date td
    where (a.occurred_at at time zone 'Asia/Kolkata')::date = td.d
    group by a.student_id
  )
  select
    t.task_date,
    coalesce(c.name, 'Unassigned') as class_name,
    t.id as task_id,
    t.title as task_title,
    t.due_at,
    s.roll_no,
    s.student_id,
    s.full_name,
    coalesce(s.email, '') as email,
    case
      when tc.completed_at is not null and tc.late then 'Completed (Late)'
      when tc.completed_at is not null then 'Completed'
      when coalesce(sda.attempts_count, 0) > 0 then 'In Progress'
      else 'Not Started'
    end as status,
    tc.completed_at,
    coalesce(tc.late, false) as late,
    coalesce(sda.accuracy_pct, 0) as accuracy_pct,
    coalesce(sda.attempts_count, 0) as attempts_count,
    round(coalesce(ad.active_seconds, 0)::numeric / 60.0, 1) as active_minutes,
    coalesce(sda.xp_today, 0) as xp_today
  from active_tasks t
  join public.allowed_students s
    on s.status = 'active'
   and (coalesce(array_length(t.class_ids, 1), 0) = 0 or s.class_id = any(t.class_ids))
   and (p_class_id is null or s.class_id = p_class_id)
  left join public.classes c on c.id = s.class_id
  left join public.task_completions tc on tc.task_id = t.id and tc.student_id = s.id
  left join student_day_attempts sda on sda.student_id = s.id
  left join public.student_activity_days ad on ad.student_id = s.id and ad.day = t.task_date
  order by t.due_at asc, c.name asc, s.roll_no asc nulls last, s.student_id asc;
end;
$$;

grant execute on function public.is_faculty_or_admin(uuid) to authenticated;
grant execute on function public.is_admin_user(uuid) to authenticated;
grant execute on function public.my_roster_student_id() to authenticated;
grant execute on function public.get_my_access_state() to authenticated;
grant execute on function public.select_user_role(text) to authenticated;
grant execute on function public.record_student_login() to authenticated;
grant execute on function public.record_student_heartbeat(integer) to authenticated;
grant execute on function public.get_daily_task_sheet(date, uuid) to authenticated;
grant execute on function public.export_daily_sheets_feed(text, date, uuid) to anon, authenticated;

-- =============================================================================
-- Faculty, Telemetry & Audit RLS Policies
-- =============================================================================

alter table public.classes enable row level security;
alter table public.faculty_members enable row level security;
alter table public.user_roles enable row level security;
alter table public.roster_imports enable row level security;
alter table public.tasks enable row level security;
alter table public.task_completions enable row level security;
alter table public.student_attempts enable row level security;
alter table public.student_scene_progress enable row level security;
alter table public.student_activity_days enable row level security;
alter table public.student_notes enable row level security;
alter table public.integrity_dismissals enable row level security;
alter table public.marks_snapshots enable row level security;
alter table public.app_settings enable row level security;
alter table public.audit_logs enable row level security;

grant select on public.user_roles to authenticated;
grant select, insert, update on public.classes to authenticated;
grant select, insert, update, delete on public.allowed_students to authenticated;
grant select, insert, update, delete on public.faculty_members to authenticated;
grant select, insert, update on public.roster_imports to authenticated;
grant select, insert, update on public.tasks to authenticated;
grant select, insert, update, delete on public.task_completions to authenticated;
grant select, insert on public.student_attempts to authenticated;
grant select, insert, update, delete on public.student_scene_progress to authenticated;
grant select, insert, update on public.student_activity_days to authenticated;
grant select, insert, delete on public.student_notes to authenticated;
grant select, insert, delete on public.integrity_dismissals to authenticated;
grant select, insert on public.marks_snapshots to authenticated;
grant select, update on public.app_settings to authenticated;
grant select, insert on public.audit_logs to authenticated;

-- user_roles: read own role (writes happen strictly via select_user_role / verify_student_account)
drop policy if exists "Users read own role" on public.user_roles;
create policy "Users read own role" on public.user_roles
  for select to authenticated using (auth.uid() = user_id);

-- allowed_students: faculty/admin full access; students never see other students
drop policy if exists "Faculty manage allowed_students" on public.allowed_students;
create policy "Faculty manage allowed_students" on public.allowed_students
  for all to authenticated
  using (public.is_faculty_or_admin(auth.uid()))
  with check (public.is_faculty_or_admin(auth.uid()));

-- classes
drop policy if exists "Faculty manage classes" on public.classes;
create policy "Faculty manage classes" on public.classes
  for all to authenticated
  using (public.is_faculty_or_admin(auth.uid()))
  with check (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Verified students read active classes" on public.classes;
create policy "Verified students read active classes" on public.classes
  for select to authenticated
  using (public.is_verified_student(auth.uid()) and archived = false);

-- faculty_members: faculty can list, only admin can insert/update/delete
drop policy if exists "Faculty read faculty list" on public.faculty_members;
create policy "Faculty read faculty list" on public.faculty_members
  for select to authenticated
  using (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Admin manage faculty list" on public.faculty_members;
create policy "Admin manage faculty list" on public.faculty_members
  for all to authenticated
  using (public.is_admin_user(auth.uid()))
  with check (public.is_admin_user(auth.uid()));

-- roster_imports
drop policy if exists "Faculty manage roster_imports" on public.roster_imports;
create policy "Faculty manage roster_imports" on public.roster_imports
  for all to authenticated
  using (public.is_faculty_or_admin(auth.uid()))
  with check (public.is_faculty_or_admin(auth.uid()));

-- tasks
drop policy if exists "Faculty manage tasks" on public.tasks;
create policy "Faculty manage tasks" on public.tasks
  for all to authenticated
  using (public.is_faculty_or_admin(auth.uid()))
  with check (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Students read published tasks" on public.tasks;
create policy "Students read published tasks" on public.tasks
  for select to authenticated
  using (public.is_verified_student(auth.uid()) and published = true);

-- task_completions
drop policy if exists "Faculty manage task_completions" on public.task_completions;
create policy "Faculty manage task_completions" on public.task_completions
  for all to authenticated
  using (public.is_faculty_or_admin(auth.uid()))
  with check (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Students manage own task_completions" on public.task_completions;
create policy "Students manage own task_completions" on public.task_completions
  for all to authenticated
  using (student_id = public.my_roster_student_id())
  with check (student_id = public.my_roster_student_id());

-- student_attempts
drop policy if exists "Faculty read attempts" on public.student_attempts;
create policy "Faculty read attempts" on public.student_attempts
  for select to authenticated
  using (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Students insert and read own attempts" on public.student_attempts;
create policy "Students insert and read own attempts" on public.student_attempts
  for all to authenticated
  using (student_id = public.my_roster_student_id())
  with check (student_id = public.my_roster_student_id());

-- student_scene_progress
drop policy if exists "Faculty manage scene_progress" on public.student_scene_progress;
create policy "Faculty manage scene_progress" on public.student_scene_progress
  for all to authenticated
  using (public.is_faculty_or_admin(auth.uid()))
  with check (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Students manage own scene_progress" on public.student_scene_progress;
create policy "Students manage own scene_progress" on public.student_scene_progress
  for all to authenticated
  using (student_id = public.my_roster_student_id())
  with check (student_id = public.my_roster_student_id());

-- student_activity_days
drop policy if exists "Faculty read activity_days" on public.student_activity_days;
create policy "Faculty read activity_days" on public.student_activity_days
  for select to authenticated
  using (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Students manage own activity_days" on public.student_activity_days;
create policy "Students manage own activity_days" on public.student_activity_days
  for all to authenticated
  using (student_id = public.my_roster_student_id())
  with check (student_id = public.my_roster_student_id());

-- student_notes, integrity_dismissals, marks_snapshots (faculty/admin only)
drop policy if exists "Faculty manage student_notes" on public.student_notes;
create policy "Faculty manage student_notes" on public.student_notes
  for all to authenticated
  using (public.is_faculty_or_admin(auth.uid()))
  with check (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Faculty manage integrity_dismissals" on public.integrity_dismissals;
create policy "Faculty manage integrity_dismissals" on public.integrity_dismissals
  for all to authenticated
  using (public.is_faculty_or_admin(auth.uid()))
  with check (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Faculty manage marks_snapshots" on public.marks_snapshots;
create policy "Faculty manage marks_snapshots" on public.marks_snapshots
  for all to authenticated
  using (public.is_faculty_or_admin(auth.uid()))
  with check (public.is_faculty_or_admin(auth.uid()));

-- app_settings: faculty can read; admin can update
drop policy if exists "Faculty read settings" on public.app_settings;
create policy "Faculty read settings" on public.app_settings
  for select to authenticated
  using (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Verified students read public settings" on public.app_settings;
create policy "Verified students read public settings" on public.app_settings
  for select to authenticated
  using (public.is_verified_student(auth.uid()));

drop policy if exists "Admin update settings" on public.app_settings;
create policy "Admin update settings" on public.app_settings
  for update to authenticated
  using (public.is_admin_user(auth.uid()))
  with check (public.is_admin_user(auth.uid()));

-- audit_logs: faculty/admin can insert; admin can view
drop policy if exists "Faculty insert audit_logs" on public.audit_logs;
create policy "Faculty insert audit_logs" on public.audit_logs
  for insert to authenticated
  with check (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Admin read audit_logs" on public.audit_logs;
create policy "Admin read audit_logs" on public.audit_logs
  for select to authenticated
  using (public.is_admin_user(auth.uid()));

-- Allow faculty to read verified student_profiles & student_progress summaries for dashboard tracking
drop policy if exists "Faculty read student_profiles" on public.student_profiles;
create policy "Faculty read student_profiles" on public.student_profiles
  for select to authenticated
  using (public.is_faculty_or_admin(auth.uid()));

drop policy if exists "Faculty read student_progress" on public.student_progress;
create policy "Faculty read student_progress" on public.student_progress
  for select to authenticated
  using (public.is_faculty_or_admin(auth.uid()));

