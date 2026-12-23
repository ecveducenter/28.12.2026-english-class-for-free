-- Run this SQL in Supabase Dashboard > SQL Editor.
create table if not exists public.student_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  name text not null,
  phone text not null,
  dob date not null,
  level text not null,
  organization text not null,
  goal text not null,
  consent boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.student_profiles
  alter column name set default 'Học viên ECV',
  alter column phone set default '',
  alter column dob set default '1900-01-01',
  alter column level set default 'Mới bắt đầu',
  alter column organization set default '',
  alter column goal set default '';

alter table public.student_profiles enable row level security;
grant all on table public.student_profiles to service_role;
-- No public policies are created. Only the backend service-role key accesses this table.

create table if not exists public.class_registrations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  phone text not null,
  level text not null,
  goal text not null,
  consent boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.class_registrations enable row level security;
grant all on table public.class_registrations to service_role;
-- No public policies are created. Only the backend service-role key accesses this table.
