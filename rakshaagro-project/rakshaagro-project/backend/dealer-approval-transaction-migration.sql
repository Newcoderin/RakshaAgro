-- Atomic dealer approval. Apply this migration before enabling the approval API.
-- Enforce one pending/approved application per user even under concurrent requests.
create unique index if not exists dealer_applications_one_active_per_user
  on public.dealer_applications(auth_user_id)
  where status in ('pending', 'approved');

-- The function is executable only by service_role (the backend's service-role client).
create or replace function public.approve_dealer_application(p_application_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.dealer_applications%rowtype;
  v_profile public.profiles%rowtype;
  v_dealer public.dealers%rowtype;
  v_hub_id uuid;
begin
  select * into v_application
  from public.dealer_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'Dealer application not found.';
  end if;

  if v_application.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'Dealer application is not pending.';
  end if;

  select * into v_profile
  from public.profiles
  where id = v_application.auth_user_id
  for update;

  if not found or v_profile.role <> 'farmer' then
    raise exception using errcode = 'P0001', message = 'Applicant profile is not eligible for dealer approval.';
  end if;

  select id into v_hub_id
  from public.hubs
  where id = v_application.hub_id and is_active = true;
  if not found then
    raise exception using errcode = 'P0001', message = 'Application hub is inactive or unavailable.';
  end if;

  insert into public.dealers (
    auth_user_id, phone, shop_name, owner_name, dealer_type, hub_id,
    form_viii_retail_no, gstin, kyc_status
  ) values (
    v_application.auth_user_id, v_application.phone, v_application.shop_name,
    v_application.owner_name, v_application.dealer_type, v_application.hub_id,
    v_application.form_viii_retail_no, v_application.gstin, 'pending'
  )
  returning * into v_dealer;

  update public.profiles
  set role = 'dealer'
  where id = v_application.auth_user_id;

  update public.dealer_applications
  set status = 'approved', reviewed_at = now()
  where id = v_application.id;

  return jsonb_build_object(
    'id', v_dealer.id,
    'shop_name', v_dealer.shop_name,
    'kyc_status', v_dealer.kyc_status
  );
end;
$$;

revoke all on function public.approve_dealer_application(uuid) from public, anon, authenticated;
grant execute on function public.approve_dealer_application(uuid) to service_role;
