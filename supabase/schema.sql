-- OrderForm schema for Supabase (Postgres). Full reference-parity data model.
-- Run this whole file once in the Supabase SQL Editor after creating a project.
-- Creates: profiles, api_keys, passkey_credentials, forms, form_collaborators,
-- products, shipping_options, coupons, promotions, submissions,
-- submission_items, form_reports, the storage buckets, all RLS policies, and
-- the table/sequence GRANTs the API roles need to reach the tables.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  telegram_chat_id text,           -- seller's own Telegram chat for order pings
  saved_payment_methods jsonb not null default '[]'::jsonb,  -- account-level saved payment methods (P0-7)
  saved_buyer_info jsonb not null default '{}'::jsonb,  -- account-level saved checkout info: {full_name, email, phone, address} (P1-12)
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles: read own" on public.profiles
  for select using (auth.uid() = id);
create policy "profiles: update own" on public.profiles
  for update using (auth.uid() = id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- api_keys
-- Keys look like: of_live_<random>. Only the SHA-256 hash is stored.
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null default 'API key',
  key_prefix text not null,        -- first chars shown in the UI, e.g. of_live_ab12
  key_hash text not null unique,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.api_keys enable row level security;

create policy "api_keys: owner manage" on public.api_keys
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ------------------------------------------------------- passkey_credentials
create table if not exists public.passkey_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  credential_id text not null unique,  -- base64url
  public_key text not null,            -- base64url COSE public key
  counter bigint not null default 0,
  transports text,
  device_label text,
  created_at timestamptz not null default now()
);

alter table public.passkey_credentials enable row level security;

create policy "passkeys: owner read/delete" on public.passkey_credentials
  for select using (auth.uid() = user_id);
create policy "passkeys: owner delete" on public.passkey_credentials
  for delete using (auth.uid() = user_id);
-- Inserts happen server-side via the service role after WebAuthn verification.

-- ------------------------------------------------------------------- forms
-- A form is an ordered list of BLOCKS stored as JSONB in `blocks`. Block types:
-- singleton blocks: form_header, products, moq_progress, customer_info,
--   address, payment_instructions, payment_proof, coupon
-- field blocks: short_text, long_text, dropdown, checkboxes, radio, number,
--   email, phone  (each: { id, type, label, required, options, placeholder, help_text })
-- `theme` JSONB: { preset, primary_color, font, background: {kind, value, value2},
--   block_border_style, block_radius, header_image_url, powered_by }
-- `settings` JSONB: { moq: number, currency: string, seller_email_notify: bool,
--   success_message?: string, mode?: "group_buy" | "storefront",
--   sale?: FormSale }
--   (mode absent = "group_buy"; storefront renders /f/<slug> as a store with
--   categories, search, and a cart, and ignores the MOQ. sale is the one
--   form-wide sale: { active, name, starts_at, ends_at, promo_interaction,
--   allow_coupons, subtotal_tiers, quantity_tiers, free_shipping_enabled,
--   free_shipping_threshold_cents }; see FormSale in lib/types.ts)
create table if not exists public.forms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  slug text not null unique,
  title text not null,
  description text,
  status text not null default 'draft' check (status in ('draft', 'published')),
  blocks jsonb not null default '[]'::jsonb,
  theme jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.forms enable row level security;

-- ------------------------------------------------------- form_collaborators
create table if not exists public.form_collaborators (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.forms (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  invited_email text not null,
  role text not null default 'collaborator' check (role in ('owner', 'collaborator')),
  created_at timestamptz not null default now(),
  unique (form_id, invited_email)
);

alter table public.form_collaborators enable row level security;

create policy "collaborators: owner manage" on public.form_collaborators
  for all using (
    exists (select 1 from public.forms f where f.id = form_id and f.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.forms f where f.id = form_id and f.owner_id = auth.uid())
  );
create policy "collaborators: self read" on public.form_collaborators
  for select using (auth.uid() = user_id);

-- Helper: can the current user access this form (owner or collaborator)?
create or replace function public.can_access_form(fid uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from public.forms f where f.id = fid and f.owner_id = auth.uid())
      or exists (select 1 from public.form_collaborators c
                 where c.form_id = fid and c.user_id = auth.uid());
$$;

create policy "forms: owner full access" on public.forms
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "forms: collaborator read/update" on public.forms
  for select using (public.can_access_form(id));
create policy "forms: collaborator update" on public.forms
  for update using (public.can_access_form(id)) with check (public.can_access_form(id));
create policy "forms: public read published" on public.forms
  for select using (status = 'published');

-- ---------------------------------------------------------------- products
-- variants JSONB: [{ id, name, price_cents, stock_quantity? }] (stock_quantity
-- null/absent = untracked). Product and variant stock_quantity are REMAINING
-- counts: decremented atomically at submit and restored on cancel by the
-- set_order_stock_state RPC (see the stock section at the bottom).
-- pricing_tiers JSONB: bulk pricing tiers. Legacy shape
-- [{ min_qty, price_cents }]: when the line quantity reaches min_qty, that
-- tier's fixed unit price applies (highest matching tier wins). Round 3
-- (#33) adds discount kinds: [{ min_qty, kind, value }] with kind
-- percent / fixed_each / fixed_total and the same semantics as the
-- per-variant bulk tiers; kind absent = the legacy fixed price. Sale pricing: sale_price_cents overrides the base price while
-- now < sale_ends_at (or sale_ends_at is null). compare_at_cents is the
-- struck-through "was" price shown next to a sale price.
-- P1-10 (migration-2026-12-17-products.sql): variants also carry unlimited,
-- low_stock_alert, max_per_order, published, note, sale_price_cents,
-- sale_ends_at, and per-variant bulk_tiers (all inside the variants JSONB,
-- no columns). Products gain volume_size (buyer-facing "30 capsules, 10 ml"
-- text), links (up to 8 URLs), and tags (badge labels).
-- Sold goals (migration-2026-12-18-sold-goals.sql): sold_goal is the
-- per-product group-buy goal (units, null = no goal); public sold counts
-- come from the product_sold_counts RPC at the bottom, never from RLS
-- reads of the order tables.
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.forms (id) on delete cascade,
  name text not null,
  description text,
  image_url text,                   -- cover image (synced with image_urls[0])
  image_urls jsonb not null default '[]'::jsonb, -- gallery images, first = cover
  label text,                       -- custom product label/badge, e.g. "Best seller"
  category text,                    -- storefront shelf/category name, null = uncategorized
  price_cents integer not null default 0 check (price_cents >= 0),
  compare_at_cents integer,
  sale_price_cents integer,
  sale_ends_at timestamptz,
  variants jsonb not null default '[]'::jsonb,
  pricing_tiers jsonb not null default '[]'::jsonb,
  stock_quantity integer check (stock_quantity is null or stock_quantity >= 0),
  volume_size text,                 -- P1-10: buyer-facing volume/size text
  links jsonb not null default '[]'::jsonb, -- P1-10: up to 8 outbound URLs
  tags jsonb not null default '[]'::jsonb,  -- P1-10: badge labels
  sold_goal integer check (sold_goal is null or sold_goal > 0), -- per-product group-buy goal (units), null = no goal
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.products enable row level security;

create policy "products: access via form" on public.products
  for all using (public.can_access_form(form_id)) with check (public.can_access_form(form_id));
create policy "products: public read for published forms" on public.products
  for select using (
    exists (select 1 from public.forms f where f.id = form_id and f.status = 'published')
  );

-- ---------------------------------------------------------- shipping_options
create table if not exists public.shipping_options (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.forms (id) on delete cascade,
  name text not null,
  description text,
  price_cents integer not null default 0 check (price_cents >= 0),
  sort_order integer not null default 0,
  is_active boolean not null default true
);

alter table public.shipping_options enable row level security;

create policy "shipping: access via form" on public.shipping_options
  for all using (public.can_access_form(form_id)) with check (public.can_access_form(form_id));
create policy "shipping: public read for published forms" on public.shipping_options
  for select using (
    exists (select 1 from public.forms f where f.id = form_id and f.status = 'published')
  );

-- ----------------------------------------------------------------- coupons
-- Coupon engine v2 (P0-6): kinds percent/fixed (entire order),
-- percent_products/fixed_products (selected products), percent_highest
-- (highest-priced item), buy_x_get_y; an optional shipping discount on
-- any coupon; limits: max_uses, per_customer_limit, first_order_only,
-- max_discount_cents (per order), discount_budget_cents (lifetime).
-- NO scheduling columns: the reference product's live editor has none (audit section 7).
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.forms (id) on delete cascade,
  code text not null,
  name text,                            -- seller-facing label, never shown to buyers
  campaign_name text,                   -- seller grouping label (list/search only)
  kind text not null default 'percent' check (kind in ('percent', 'fixed', 'percent_products', 'fixed_products', 'percent_highest', 'buy_x_get_y')),
  value integer not null default 0,     -- percent (1-100) or fixed cents (per selected item for fixed_products)
  product_ids text[] not null default '{}',  -- scope for the selected-products / buy_x_get_y kinds
  buy_qty integer,                      -- buy_x_get_y: units the buyer must buy
  get_qty integer,                      -- buy_x_get_y: units discounted per set
  get_percent integer,                  -- buy_x_get_y: percent off the "get" units (100 = free)
  shipping_discount_kind text not null default 'none' check (shipping_discount_kind in ('none', 'percent', 'fixed', 'free')),
  shipping_discount_value integer not null default 0,  -- percent or fixed cents
  min_subtotal_cents integer,           -- checked against the eligible base
  min_items integer,                    -- eligible item count
  max_uses integer,
  uses integer not null default 0,
  per_customer_limit integer,           -- redemptions per buyer contact
  first_order_only boolean not null default false,
  max_discount_cents integer,           -- per-order cap on this coupon's total discount
  discount_budget_cents integer,        -- lifetime cap on discount granted
  budget_used_cents integer not null default 0,
  stacking_mode text not null default 'stackable' check (stacking_mode in ('stackable', 'exclusive')),
  expires_at timestamptz,
  is_active boolean not null default true,
  unique (form_id, code)
);

alter table public.coupons enable row level security;

create policy "coupons: access via form" on public.coupons
  for all using (public.can_access_form(form_id)) with check (public.can_access_form(form_id));
-- No public read: coupon validation happens server-side at order time.

-- coupon_redemptions (one row per coupon/order) is defined after
-- submissions below, since it references both tables.

-- -------------------------------------------------------------- promotions
-- kind: 'product_percent'  config { product_id, percent }
--       'bundle'           config { product_ids: [], bundle_price_cents }
--       'buy_x_get_y'      config { product_id, buy_qty, get_qty, get_percent (100 = free) }
-- excluded_product_ids: products the promo never applies to.
create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.forms (id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('product_percent', 'bundle', 'buy_x_get_y')),
  config jsonb not null default '{}'::jsonb,
  excluded_product_ids jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.promotions enable row level security;

create policy "promotions: access via form" on public.promotions
  for all using (public.can_access_form(form_id)) with check (public.can_access_form(form_id));
create policy "promotions: public read for published forms" on public.promotions
  for select using (
    exists (select 1 from public.forms f where f.id = form_id and f.status = 'published')
  );

-- ------------------------------------------------------------- submissions
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.forms (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,  -- buyer's account when checked out signed in (P1-12); null = guest
  order_number text,                    -- short human-readable code, #A1B2C3
  buyer_name text not null,
  buyer_first_name text,
  buyer_last_name text,
  buyer_username text,                  -- @handle from the customer info block
  buyer_contact text not null,          -- email, Telegram handle, or phone
  buyer_notes text,
  address jsonb,                        -- shipping address block answers
  answers jsonb not null default '{}'::jsonb,  -- field block answers, keyed by block id
  shipping_option_id uuid references public.shipping_options (id) on delete set null,
  shipping_name text,
  payment_proof_url text,
  payment_method text,                  -- chosen structured payment method label
  payment_verification text,            -- buyer's TXID / cashtag for that method
  payment_adjustment_cents integer not null default 0,  -- method surcharge/discount, signed, included in total (P0-7)
  payment_due boolean not null default false,  -- placed under Request payment later with no proof/TXID (P0-7)
  coupon_code text,                     -- first applied code (legacy single-code field)
  coupon_codes text[] not null default '{}',  -- every code applied to the order (P0-6)
  coupons_applied boolean not null default false,  -- true while this order's coupon redemptions count against uses/budget
  subtotal_cents integer not null default 0,
  discount_cents integer not null default 0,
  sale_name text,                       -- form-wide sale that discounted this order (P0-5)
  sale_discount_cents integer not null default 0,  -- sale's share of discount_cents
  shipping_cents integer not null default 0,
  total_cents integer not null default 0,
  promo_summary text,                   -- human-readable promos applied
  status text not null default 'new' check (status in ('new', 'on_hold', 'paid', 'ordered_from_vendor', 'in_production', 'packing', 'partially_shipped', 'ready_for_pickup', 'shipped', 'direct_vendor_shipped', 'done', 'return_received', 'return_refunded', 'cancelled')),
  tracking_number text,                 -- seller-entered tracking number(s), one per line
  seller_notes text,                    -- private seller-only notes, never shown to buyers
  stock_applied boolean not null default false,  -- true while this order's quantities are decremented from stock
  adjustments jsonb,                    -- seller-applied adjustments: manual discount + seller coupon (P1-11)
  edit_history jsonb not null default '[]'::jsonb,  -- append-only seller edit history (P1-11)
  created_at timestamptz not null default now()
);

alter table public.submissions enable row level security;

create policy "submissions: access via form" on public.submissions
  for select using (public.can_access_form(form_id));
create policy "submissions: update via form" on public.submissions
  for update using (public.can_access_form(form_id)) with check (public.can_access_form(form_id));
create policy "submissions: public insert into published forms" on public.submissions
  for insert with check (
    exists (select 1 from public.forms f where f.id = form_id and f.status = 'published')
  );

-- --------------------------------------------------------- submission_items
create table if not exists public.submission_items (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  product_id uuid references public.products (id) on delete set null,
  product_name text not null,
  variant_id text,                      -- products.variants JSONB id, for stock restore
  variant_name text,
  unit_price_cents integer not null,
  quantity integer not null check (quantity > 0),
  line_total_cents integer not null
);

alter table public.submission_items enable row level security;

create policy "items: access via form" on public.submission_items
  for select using (
    exists (
      select 1 from public.submissions s
      where s.id = submission_id and public.can_access_form(s.form_id)
    )
  );
create policy "items: public insert for published forms" on public.submission_items
  for insert with check (
    exists (
      select 1 from public.submissions s
      join public.forms f on f.id = s.form_id
      where s.id = submission_id and f.status = 'published'
    )
  );

-- ------------------------------------------------------- coupon_redemptions
-- One row per (coupon, order): the discount it granted and whether a
-- cancel has given the use back. Written only by set_order_coupon_state.
create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons (id) on delete cascade,
  submission_id uuid not null references public.submissions (id) on delete cascade,
  discount_cents integer not null default 0,
  released boolean not null default false,
  created_at timestamptz not null default now(),
  unique (coupon_id, submission_id)
);

alter table public.coupon_redemptions enable row level security;

create policy "coupon_redemptions: access via form" on public.coupon_redemptions
  for all
  using (exists (
    select 1 from public.coupons c
    where c.id = coupon_id and public.can_access_form(c.form_id)
  ))
  with check (exists (
    select 1 from public.coupons c
    where c.id = coupon_id and public.can_access_form(c.form_id)
  ));

-- ------------------------------------------------------------ form_reports
create table if not exists public.form_reports (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.forms (id) on delete cascade,
  reason text not null,
  details text,
  created_at timestamptz not null default now()
);

alter table public.form_reports enable row level security;

create policy "reports: public insert" on public.form_reports
  for insert with check (true);
create policy "reports: owner read" on public.form_reports
  for select using (
    exists (select 1 from public.forms f where f.id = form_id and f.owner_id = auth.uid())
  );

-- ------------------------------------------------------------------ storage
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

-- Payment proofs are private: buyers upload through the server (service
-- role), sellers read them through signed URLs generated server-side.
insert into storage.buckets (id, name, public, file_size_limit)
values ('payment-proofs', 'payment-proofs', false, 26214400)
on conflict (id) do nothing;

create policy "product-images: public read" on storage.objects
  for select using (bucket_id = 'product-images');
create policy "product-images: owner upload" on storage.objects
  for insert with check (
    bucket_id = 'product-images'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "product-images: owner update" on storage.objects
  for update using (
    bucket_id = 'product-images' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy "product-images: owner delete" on storage.objects
  for delete using (
    bucket_id = 'product-images' and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ------------------------------------------------------------------ indexes
create index if not exists idx_products_form on public.products (form_id, sort_order);
create index if not exists idx_shipping_form on public.shipping_options (form_id, sort_order);
create index if not exists idx_submissions_form on public.submissions (form_id, created_at desc);
create index if not exists idx_submissions_user_id on public.submissions (user_id, created_at desc);
create index if not exists idx_submissions_buyer_contact_lower on public.submissions (lower(buyer_contact), created_at desc);
create unique index if not exists idx_submissions_form_order_number on public.submissions (form_id, order_number);
create index if not exists idx_items_submission on public.submission_items (submission_id);
create index if not exists idx_collab_user on public.form_collaborators (user_id);
create index if not exists idx_api_keys_hash on public.api_keys (key_hash);

-- ------------------------------------------------- stock decrement RPC
-- set_order_stock_state moves product/variant stock for one order
-- atomically (guarded, never negative) and flips
-- submissions.stock_applied in the same transaction, so an order's
-- stock is decremented exactly once at submit and restored exactly
-- once on cancel. Execute is service_role-only by design.

create or replace function public.set_order_stock_state(
  p_submission_id uuid,
  p_items jsonb,
  p_applied boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current boolean;
  v_prod record;
  v_var record;
  v_elem jsonb;
  v_variants jsonb;
  v_available int;
begin
  -- Lock the submission row first: concurrent transitions of the same
  -- order serialize here, which makes the stock_applied check below
  -- atomic with the flip at the end.
  select stock_applied into v_current
  from public.submissions
  where id = p_submission_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'order_not_found');
  end if;

  -- Idempotent: already in the requested state, nothing to do.
  if v_current = p_applied then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;

  -- Lock every affected product row up front, in id order (deadlock-safe),
  -- so the check phase and the apply phase see one consistent snapshot.
  perform 1
  from public.products
  where id in (
    select distinct (e ->> 'product_id')::uuid
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
    where e ->> 'product_id' is not null
  )
  order by id
  for update;

  -- Phase 1 (apply only): verify every tracked pool can cover the order
  -- BEFORE mutating anything. Restore never needs a check: it only adds.
  if p_applied then
    for v_prod in
      select p.id, p.name, p.stock_quantity,
             sum((e ->> 'quantity')::int) as qty
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
      join public.products p on p.id = (e ->> 'product_id')::uuid
      group by p.id, p.name, p.stock_quantity
    loop
      if v_prod.stock_quantity is not null
        and v_prod.qty > v_prod.stock_quantity then
        return jsonb_build_object('ok', false, 'failure', jsonb_build_object(
          'product_id', v_prod.id,
          'product_name', v_prod.name,
          'variant_id', null,
          'variant_name', null,
          'available', v_prod.stock_quantity
        ));
      end if;
    end loop;

    for v_var in
      select (e ->> 'product_id')::uuid as product_id,
             e ->> 'variant_id' as variant_id,
             sum((e ->> 'quantity')::int) as qty
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
      where e ->> 'variant_id' is not null
      group by 1, 2
    loop
      select name, variants into v_prod
      from public.products
      where id = v_var.product_id;
      if not found then continue; end if;

      select elem into v_elem
      from jsonb_array_elements(v_prod.variants) elem
      where elem ->> 'id' = v_var.variant_id
      limit 1;
      -- Unknown or untracked variant: no pool to guard.
      if v_elem is null or (v_elem ->> 'stock_quantity') is null then
        continue;
      end if;

      v_available := (v_elem ->> 'stock_quantity')::int;
      if v_var.qty > v_available then
        return jsonb_build_object('ok', false, 'failure', jsonb_build_object(
          'product_id', v_var.product_id,
          'product_name', v_prod.name,
          'variant_id', v_var.variant_id,
          'variant_name', v_elem ->> 'name',
          'available', v_available
        ));
      end if;
    end loop;
  end if;

  -- Phase 2: apply the deltas (apply = -qty, restore = +qty). Untracked
  -- pools (stock_quantity null) are skipped. Phase 1 guarantees product
  -- and variant counts cannot go negative on apply.
  for v_prod in
    select p.id, sum((e ->> 'quantity')::int) as qty
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
    join public.products p on p.id = (e ->> 'product_id')::uuid
    group by p.id
  loop
    update public.products
    set stock_quantity = stock_quantity
      + (case when p_applied then -v_prod.qty else v_prod.qty end)
    where id = v_prod.id
      and stock_quantity is not null;
  end loop;

  for v_var in
    select (e ->> 'product_id')::uuid as product_id,
           e ->> 'variant_id' as variant_id,
           sum((e ->> 'quantity')::int) as qty
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e
    where e ->> 'variant_id' is not null
    group by 1, 2
  loop
    select variants into v_variants
    from public.products
    where id = v_var.product_id;
    if not found or v_variants is null then continue; end if;

    select elem into v_elem
    from jsonb_array_elements(v_variants) elem
    where elem ->> 'id' = v_var.variant_id
    limit 1;
    if v_elem is null or (v_elem ->> 'stock_quantity') is null then
      continue;
    end if;

    v_available := (v_elem ->> 'stock_quantity')::int;
    select coalesce(
      jsonb_agg(
        case
          when elem ->> 'id' = v_var.variant_id
          then elem || jsonb_build_object(
            'stock_quantity',
            v_available + (case when p_applied then -v_var.qty else v_var.qty end)
          )
          else elem
        end
        order by ord
      ),
      '[]'::jsonb
    )
    into v_variants
    from jsonb_array_elements(v_variants) with ordinality as t(elem, ord);

    update public.products
    set variants = v_variants
    where id = v_var.product_id;
  end loop;

  update public.submissions
  set stock_applied = p_applied
  where id = p_submission_id;

  return jsonb_build_object('ok', true, 'changed', true);
end;
$$;

-- Stock may only move through the API routes' service-role client.
revoke all on function public.set_order_stock_state(uuid, jsonb, boolean)
  from public;
grant execute on function public.set_order_stock_state(uuid, jsonb, boolean)
  to service_role;

-- set_order_coupon_state moves coupon uses/budget for one order
-- (P0-6): applies or releases the order's redemptions atomically.
create or replace function public.set_order_coupon_state(
  p_submission_id uuid,
  p_redemptions jsonb,
  p_applied boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current boolean;
  v_form uuid;
  v_contact text;
  v_legacy_code text;
  v_rec record;
  v_coupon record;
  v_discount int;
  v_count int;
begin
  -- Lock the submission row first: concurrent transitions of the same
  -- order serialize here, which makes the coupons_applied check below
  -- atomic with the flip at the end.
  select coupons_applied, form_id, buyer_contact, coupon_code
  into v_current, v_form, v_contact, v_legacy_code
  from public.submissions
  where id = p_submission_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'order_not_found');
  end if;

  -- Idempotent: already in the requested state, nothing to do.
  if v_current = p_applied then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;

  if p_applied then
    -- Lock every affected coupon row up front, in id order
    -- (deadlock-safe), so checks and counter updates see one snapshot.
    perform 1
    from public.coupons
    where id in (
      select distinct (e ->> 'coupon_id')::uuid
      from jsonb_array_elements(coalesce(p_redemptions, '[]'::jsonb)) e
      where e ->> 'coupon_id' is not null
    )
    order by id
    for update;

    -- Phase 1: verify every limit BEFORE mutating any counter. Duplicate
    -- entries for one coupon are aggregated: one use per coupon per
    -- order, discounts summed.
    for v_rec in
      select (e ->> 'coupon_id')::uuid as coupon_id,
             sum(coalesce((e ->> 'discount_cents')::int, 0)) as discount
      from jsonb_array_elements(coalesce(p_redemptions, '[]'::jsonb)) e
      where e ->> 'coupon_id' is not null
      group by 1
    loop
      select * into v_coupon from public.coupons where id = v_rec.coupon_id;
      if not found then
        return jsonb_build_object('ok', false, 'failure', jsonb_build_object(
          'code', 'not_found', 'coupon_id', v_rec.coupon_id,
          'message', 'That coupon code is not valid.'));
      end if;

      if v_coupon.max_uses is not null and v_coupon.uses + 1 > v_coupon.max_uses then
        return jsonb_build_object('ok', false, 'failure', jsonb_build_object(
          'code', 'max_uses', 'coupon_id', v_coupon.id, 'coupon_code', v_coupon.code,
          'message', 'That code has reached its usage limit.'));
      end if;

      if v_coupon.discount_budget_cents is not null
        and v_coupon.budget_used_cents + v_rec.discount > v_coupon.discount_budget_cents then
        return jsonb_build_object('ok', false, 'failure', jsonb_build_object(
          'code', 'budget', 'coupon_id', v_coupon.id, 'coupon_code', v_coupon.code,
          'message', 'That code has reached its discount budget.'));
      end if;

      if v_coupon.per_customer_limit is not null then
        select count(*) into v_count
        from public.coupon_redemptions r
        join public.submissions s on s.id = r.submission_id
        where r.coupon_id = v_coupon.id
          and s.buyer_contact = v_contact
          and not r.released
          and s.status <> 'cancelled'
          and s.id <> p_submission_id;
        if v_count >= v_coupon.per_customer_limit then
          return jsonb_build_object('ok', false, 'failure', jsonb_build_object(
            'code', 'per_customer', 'coupon_id', v_coupon.id, 'coupon_code', v_coupon.code,
            'limit', v_coupon.per_customer_limit,
            'message', 'That code has reached its per-customer limit.'));
        end if;
      end if;

      if v_coupon.first_order_only then
        select count(*) into v_count
        from public.submissions s
        where s.form_id = v_form
          and s.buyer_contact = v_contact
          and s.status <> 'cancelled'
          and s.id <> p_submission_id;
        if v_count > 0 then
          return jsonb_build_object('ok', false, 'failure', jsonb_build_object(
            'code', 'first_order', 'coupon_id', v_coupon.id, 'coupon_code', v_coupon.code,
            'message', 'That code is for first orders only.'));
        end if;
      end if;
    end loop;

    -- Phase 2: record the redemptions and move the counters.
    for v_rec in
      select (e ->> 'coupon_id')::uuid as coupon_id,
             sum(coalesce((e ->> 'discount_cents')::int, 0)) as discount
      from jsonb_array_elements(coalesce(p_redemptions, '[]'::jsonb)) e
      where e ->> 'coupon_id' is not null
      group by 1
    loop
      insert into public.coupon_redemptions (coupon_id, submission_id, discount_cents, released)
      values (v_rec.coupon_id, p_submission_id, v_rec.discount, false)
      on conflict (coupon_id, submission_id)
      do update set discount_cents = excluded.discount_cents, released = false;
      update public.coupons
      set uses = uses + 1,
          budget_used_cents = budget_used_cents + v_rec.discount
      where id = v_rec.coupon_id;
    end loop;
  else
    -- Release: give back exactly what this order's unreleased redemption
    -- rows took, then mark them released so a second release is a no-op
    -- (the coupons_applied flip below also guards it).
    perform 1
    from public.coupons
    where id in (
      select coupon_id from public.coupon_redemptions
      where submission_id = p_submission_id and not released
    )
    order by id
    for update;

    for v_rec in
      select coupon_id, discount_cents
      from public.coupon_redemptions
      where submission_id = p_submission_id and not released
    loop
      update public.coupons
      set uses = greatest(0, uses - 1),
          budget_used_cents = greatest(0, budget_used_cents - v_rec.discount_cents)
      where id = v_rec.coupon_id;
      update public.coupon_redemptions
      set released = true
      where submission_id = p_submission_id and coupon_id = v_rec.coupon_id;
    end loop;

    -- Legacy fallback: orders placed before coupon_redemptions existed
    -- were marked applied with only the single coupon_code recorded.
    -- Release that one use (their budget share was never tracked).
    if not exists (
      select 1 from public.coupon_redemptions where submission_id = p_submission_id
    ) and v_legacy_code is not null then
      update public.coupons
      set uses = greatest(0, uses - 1)
      where form_id = v_form and code = v_legacy_code;
    end if;
  end if;

  update public.submissions
  set coupons_applied = p_applied
  where id = p_submission_id;

  return jsonb_build_object('ok', true, 'changed', true);
end;
$$;

-- Coupon counters may only move through the API routes' service-role client.
revoke all on function public.set_order_coupon_state(uuid, jsonb, boolean)
  from public;
grant execute on function public.set_order_coupon_state(uuid, jsonb, boolean)
  to service_role;

-- ------------------------------------------------- stock replacement
-- P1-11 (Edit Order): swap the stock quantities an applied order holds
-- for an edited set, in ONE transaction. Full semantics in
-- supabase/migration-2026-12-17-order-edits.sql: the submission row is
-- locked first (stock_applied false = no-op success, so editing a
-- cancelled order stays stock-neutral), every tracked pool (product
-- pool and each variant pool, the set_order_stock_state two-pool
-- model) is checked against (remaining + what this order gives back)
-- before any count moves, then the net deltas (old - new) apply.
-- stock_applied stays true throughout.
create or replace function public.replace_order_stock(
  p_submission_id uuid,
  p_old_items jsonb,
  p_new_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_applied boolean;
  v_product record;
  v_variant record;
  v_held integer;
  v_wanted integer;
  v_available integer;
  d record;
begin
  select stock_applied into v_applied
    from public.submissions
   where id = p_submission_id
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'order not found');
  end if;
  if not v_applied then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;

  drop table if exists _edit_deltas;
  create temp table _edit_deltas (
    product_id uuid not null,
    variant_id uuid,
    delta integer not null
  ) on commit drop;

  -- Phase 1: lock each involved product (ascending id order), check
  -- its pools, and stage the deltas. Nothing outside the temp table
  -- changes in this phase.
  for v_product in
    select p.id, p.name, p.stock_quantity, p.variants
      from public.products p
     where p.id in (
       select (item ->> 'product_id')::uuid
         from (
           select e as item
             from jsonb_array_elements(
               case when jsonb_typeof(p_old_items) = 'array' then p_old_items else '[]'::jsonb end
             ) as t(e)
           union all
           select e
             from jsonb_array_elements(
               case when jsonb_typeof(p_new_items) = 'array' then p_new_items else '[]'::jsonb end
             ) as t(e)
         ) items
        where item ->> 'product_id' is not null
     )
     order by p.id
     for update
  loop
    if v_product.stock_quantity is not null then
      select coalesce(sum((item ->> 'quantity')::int), 0) into v_held
        from jsonb_array_elements(
          case when jsonb_typeof(p_old_items) = 'array' then p_old_items else '[]'::jsonb end
        ) item
       where (item ->> 'product_id')::uuid = v_product.id;
      select coalesce(sum((item ->> 'quantity')::int), 0) into v_wanted
        from jsonb_array_elements(
          case when jsonb_typeof(p_new_items) = 'array' then p_new_items else '[]'::jsonb end
        ) item
       where (item ->> 'product_id')::uuid = v_product.id;
      v_available := v_product.stock_quantity + v_held;
      if v_wanted > v_available then
        return jsonb_build_object(
          'ok', false,
          'failure', jsonb_build_object(
            'product_id', v_product.id,
            'product_name', v_product.name,
            'variant_id', null,
            'variant_name', null,
            'available', v_available
          )
        );
      end if;
      if v_held - v_wanted <> 0 then
        insert into _edit_deltas (product_id, variant_id, delta)
        values (v_product.id, null, v_held - v_wanted);
      end if;
    end if;

    for v_variant in
      select v.elem ->> 'id' as variant_id,
             v.elem ->> 'name' as variant_name,
             (v.elem ->> 'stock_quantity')::int as variant_stock
        from jsonb_array_elements(
          case when jsonb_typeof(v_product.variants) = 'array' then v_product.variants else '[]'::jsonb end
        ) v(elem)
       where (v.elem ->> 'stock_quantity') is not null
    loop
      select coalesce(sum((item ->> 'quantity')::int), 0) into v_held
        from jsonb_array_elements(
          case when jsonb_typeof(p_old_items) = 'array' then p_old_items else '[]'::jsonb end
        ) item
       where (item ->> 'product_id')::uuid = v_product.id
         and (item ->> 'variant_id')::uuid = v_variant.variant_id::uuid;
      select coalesce(sum((item ->> 'quantity')::int), 0) into v_wanted
        from jsonb_array_elements(
          case when jsonb_typeof(p_new_items) = 'array' then p_new_items else '[]'::jsonb end
        ) item
       where (item ->> 'product_id')::uuid = v_product.id
         and (item ->> 'variant_id')::uuid = v_variant.variant_id::uuid;
      v_available := v_variant.variant_stock + v_held;
      if v_wanted > v_available then
        return jsonb_build_object(
          'ok', false,
          'failure', jsonb_build_object(
            'product_id', v_product.id,
            'product_name', v_product.name,
            'variant_id', v_variant.variant_id::uuid,
            'variant_name', v_variant.variant_name,
            'available', v_available
          )
        );
      end if;
      if v_held - v_wanted <> 0 then
        insert into _edit_deltas (product_id, variant_id, delta)
        values (v_product.id, v_variant.variant_id::uuid, v_held - v_wanted);
      end if;
    end loop;
  end loop;

  -- Phase 2: apply the staged deltas.
  for d in select * from _edit_deltas where variant_id is null loop
    update public.products
       set stock_quantity = greatest(0, stock_quantity + d.delta)
     where id = d.product_id;
  end loop;
  for d in select * from _edit_deltas where variant_id is not null loop
    update public.products p
       set variants = (
         select jsonb_agg(
           case
             when (v ->> 'id')::uuid = d.variant_id
             then jsonb_set(
               v,
               '{stock_quantity}',
               to_jsonb(greatest(0, (v ->> 'stock_quantity')::int + d.delta))
             )
             else v
           end
           order by ord
         )
         from jsonb_array_elements(
           case when jsonb_typeof(p.variants) = 'array' then p.variants else '[]'::jsonb end
         ) with ordinality as t(v, ord)
       )
     where p.id = d.product_id;
  end loop;

  return jsonb_build_object('ok', true, 'changed', true);
end;
$$;

revoke all on function public.replace_order_stock(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.replace_order_stock(uuid, jsonb, jsonb) to service_role;

-- ------------------------------------------------------- sold counts RPC
-- product_sold_counts feeds the per-product Sold goal progress bars.
-- SECURITY DEFINER because the order tables are not anon-readable; it
-- exposes only product ids and aggregate quantities for one form, over
-- submissions whose status is not a dead status ('cancelled',
-- 'return_received', 'return_refunded'). See
-- migration-2026-12-18-sold-goals.sql.

create or replace function public.product_sold_counts(p_form_id uuid)
returns table (product_id uuid, sold_quantity bigint)
language sql
security definer
set search_path = public
stable
as $$
  select si.product_id, sum(si.quantity)::bigint as sold_quantity
  from public.submission_items si
  join public.submissions s on s.id = si.submission_id
  where s.form_id = p_form_id
    and si.product_id is not null
    and s.status not in ('cancelled', 'return_received', 'return_refunded')
  group by si.product_id;
$$;

revoke all on function public.product_sold_counts(uuid) from public;
grant execute on function public.product_sold_counts(uuid)
  to anon, authenticated, service_role;

-- ------------------------------------------------------------------- grants
-- RLS policies above decide WHICH rows a role can touch, but the roles still
-- need base table privileges to reach the tables at all. Without these grants
-- every PostgREST query fails with "permission denied for table ...".
grant select, insert, update, delete on all tables in schema public
  to anon, authenticated, service_role;
grant usage, select on all sequences in schema public
  to anon, authenticated, service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant usage, select on sequences to anon, authenticated, service_role;
