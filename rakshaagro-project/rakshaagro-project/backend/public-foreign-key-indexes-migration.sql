-- Performance indexes for public-schema foreign keys identified by Supabase advisors.
-- Safe to re-run. This migration does not change data, constraints, or RLS policies.

create index if not exists batches_hub_id_idx
  on public.batches (hub_id);
create index if not exists batches_product_id_idx
  on public.batches (product_id);

create index if not exists dealer_applications_hub_id_idx
  on public.dealer_applications (hub_id);

create index if not exists dealers_hub_id_idx
  on public.dealers (hub_id);

create index if not exists farmer_enquiries_farmer_auth_user_id_idx
  on public.farmer_enquiries (farmer_auth_user_id);
create index if not exists farmer_enquiries_product_id_idx
  on public.farmer_enquiries (product_id);

create index if not exists form_ix_certificates_dealer_id_idx
  on public.form_ix_certificates (dealer_id);
create index if not exists form_ix_certificates_hub_id_idx
  on public.form_ix_certificates (hub_id);

create index if not exists order_items_batch_code_idx
  on public.order_items (batch_code);
create index if not exists order_items_order_id_idx
  on public.order_items (order_id);
create index if not exists order_items_product_id_idx
  on public.order_items (product_id);

create index if not exists orders_hub_id_idx
  on public.orders (hub_id);

create index if not exists products_supplier_id_idx
  on public.products (supplier_id);
