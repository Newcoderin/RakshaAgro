-- Atomic dealer order creation with dealer-scoped idempotency.
-- Apply this migration before enabling POST /api/orders.
alter table public.orders
  add column if not exists idempotency_key uuid;

create unique index if not exists orders_dealer_idempotency_key_uidx
  on public.orders(dealer_id, idempotency_key)
  where idempotency_key is not null;

create or replace function public.create_dealer_order(
  p_dealer_id uuid,
  p_hub_id uuid,
  p_payment_mode text,
  p_gross_amount_inr numeric,
  p_cash_discount_inr numeric,
  p_delivery_fee_inr numeric,
  p_net_payable_inr numeric,
  p_bio_bundle_compliant boolean,
  p_idempotency_key uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_items jsonb;
  v_existing boolean := false;
  v_item jsonb;
begin
  if p_payment_mode not in ('upi_rtgs', 'nbfc_bnpl') then
    raise exception using errcode = '22023', message = 'Unsupported payment mode.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 50 then
    raise exception using errcode = '22023', message = 'Invalid order items.';
  end if;

  insert into public.orders (
    dealer_id, hub_id, payment_mode, gross_amount_inr,
    cash_discount_inr, delivery_fee_inr, net_payable_inr,
    bio_bundle_compliant, status, idempotency_key
  ) values (
    p_dealer_id, p_hub_id, p_payment_mode, p_gross_amount_inr,
    p_cash_discount_inr, p_delivery_fee_inr, p_net_payable_inr,
    p_bio_bundle_compliant, 'pending', p_idempotency_key
  )
  on conflict (dealer_id, idempotency_key) where idempotency_key is not null
  do nothing
  returning * into v_order;

  if not found then
    -- A concurrent retry may have inserted the row while this request waited.
    select * into v_order
    from public.orders
    where dealer_id = p_dealer_id and idempotency_key = p_idempotency_key
    for update;
    if not found then
      raise exception using errcode = '40001', message = 'Could not resolve idempotent order.';
    end if;
    v_existing := true;
  else
    for v_item in select value from jsonb_array_elements(p_items)
    loop
      insert into public.order_items (
        order_id, product_id, qty_cases, unit_price_inr
      ) values (
        v_order.id,
        (v_item->>'product_id'),
        (v_item->>'qty_cases')::integer,
        (v_item->>'unit_price_inr')::numeric
      );
    end loop;
  end if;

  select coalesce(jsonb_agg(to_jsonb(oi)), '[]'::jsonb)
  into v_items
  from public.order_items oi
  where oi.order_id = v_order.id;

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'items', v_items,
    'replayed', v_existing
  );
end;
$$;

revoke all on function public.create_dealer_order(uuid, uuid, text, numeric, numeric, numeric, numeric, boolean, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_dealer_order(uuid, uuid, text, numeric, numeric, numeric, numeric, boolean, uuid, jsonb)
  to service_role;
