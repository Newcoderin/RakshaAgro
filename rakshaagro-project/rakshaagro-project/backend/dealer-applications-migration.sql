-- Dealer applications are reviewed before dealer privileges are granted.
-- Existing sample dealer data is not modified.
create table if not exists public.dealer_applications (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null references public.profiles(id) on delete cascade,
  phone text not null,
  shop_name text not null,
  owner_name text not null,
  dealer_type text not null default 'retailer'
    check (dealer_type in ('retailer', 'fpo')),
  hub_id uuid not null references public.hubs(id),
  form_viii_retail_no text not null,
  gstin text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists dealer_applications_auth_user_id_idx
  on public.dealer_applications(auth_user_id);
create index if not exists dealer_applications_status_idx
  on public.dealer_applications(status);

alter table public.dealer_applications enable row level security;
revoke all on public.dealer_applications from anon, authenticated;
