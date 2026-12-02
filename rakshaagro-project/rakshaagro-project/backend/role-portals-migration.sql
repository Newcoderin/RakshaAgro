-- RakshaAgro: one Supabase Auth identity, role-specific portals.
-- Run after the existing schema.sql. This is additive and keeps the existing dealers table.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  phone text,
  full_name text,
  role text not null check (role in ('farmer','dealer')),
  created_at timestamptz not null default now()
);

-- Existing dealer identities are classified as dealers.
insert into public.profiles (id, phone, role)
select d.auth_user_id, d.phone, 'dealer'
from public.dealers d
where d.auth_user_id is not null
on conflict (id) do nothing;

create table if not exists public.farmers (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references public.profiles(id) on delete cascade,
  phone text,
  full_name text not null,
  village text not null,
  district text not null,
  state text not null,
  crops text[] not null default '{}',
  land_acres numeric(10,2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.farmer_enquiries (
  id uuid primary key default gen_random_uuid(),
  farmer_auth_user_id uuid not null references public.profiles(id) on delete cascade,
  crop text not null,
  issue text not null,
  product_id text references public.products(id),
  notes text,
  status text not null default 'new',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.farmers enable row level security;
alter table public.farmer_enquiries enable row level security;

-- Profiles are provisioned by the trusted backend; users cannot self-upgrade/change role.
drop policy if exists "profile read own" on public.profiles;
create policy "profile read own" on public.profiles for select to authenticated
using (id = auth.uid());

drop policy if exists "farmer read own" on public.farmers;
create policy "farmer read own" on public.farmers for select to authenticated
using (auth_user_id = auth.uid());

drop policy if exists "farmer insert own" on public.farmers;
create policy "farmer insert own" on public.farmers for insert to authenticated
with check (auth_user_id = auth.uid() and exists (
  select 1 from public.profiles p where p.id = auth.uid() and p.role = 'farmer'
));

drop policy if exists "farmer update own" on public.farmers;
create policy "farmer update own" on public.farmers for update to authenticated
using (auth_user_id = auth.uid() and exists (
  select 1 from public.profiles p where p.id = auth.uid() and p.role = 'farmer'
))
with check (auth_user_id = auth.uid() and exists (
  select 1 from public.profiles p where p.id = auth.uid() and p.role = 'farmer'
));

drop policy if exists "farmer create own enquiries" on public.farmer_enquiries;
create policy "farmer create own enquiries" on public.farmer_enquiries for insert to authenticated
with check (farmer_auth_user_id = auth.uid() and exists (
  select 1 from public.profiles p where p.id = auth.uid() and p.role = 'farmer'
));

drop policy if exists "farmer read own enquiries" on public.farmer_enquiries;
create policy "farmer read own enquiries" on public.farmer_enquiries for select to authenticated
using (farmer_auth_user_id = auth.uid());

-- The Express API uses the service-role key and performs explicit role checks.
