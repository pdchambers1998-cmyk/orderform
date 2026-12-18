-- Migration 2026-12-17: coupon engine v2 (P0-6, see BACKEND-PARITY.md).
-- Run this once in the Supabase SQL Editor on a project that was set up
-- with an earlier schema.sql. The column adds, the table, and the
-- function are idempotent; the submissions BACKFILL is guarded by
-- `coupon_codes = '{}'` so a rerun is a no-op for rows it already
-- converted.
--
-- What this adds:
--   1. coupons: the v2 shape. New kinds (percent_products, fixed_products,
--      percent_highest, buy_x_get_y) join percent/fixed; product scope
--      (product_ids), buy/get fields, a shipping discount that can ride
--      on ANY coupon (the reference product: "Shipping discount None/%/Fixed/Free"),
--      min_items, and the limit set: per_customer_limit, first_order_only,
--      max_discount_cents (per-order cap), discount_budget_cents +
--      budget_used_cents (lifetime budget), campaign_name, stacking_mode
--      (stackable/exclusive), and a seller-facing name. NO scheduling
--      columns: the reference product's live editor has none (audit 2026-12-17 section
--      7, GAPS i), so none is built for parity.
--   2. submissions.coupon_codes text[]: every code applied to the order
--      (the legacy coupon_code column keeps the first code).
--      submissions.coupons_applied: true while the order's redemptions
--      are counted against the coupons' uses/budget. Flipped only by
--      set_order_coupon_state, in the same transaction as the counter
--      changes, so a redemption is counted exactly once and released
--      exactly once (the stock_applied discipline, P0-3).
--   3. coupon_redemptions: one row per (coupon, order) with the discount
--      it granted; released = true once a cancel gave the use back.
--   4. set_order_coupon_state(uuid, jsonb, boolean): the atomic
--      redemption adjuster. Locks the submission row and the affected
--      coupon rows, verifies every limit (total uses, budget,
--      per-customer, first-order) BEFORE mutating any counter, applies
--      the counter deltas and redemption rows, and flips
--      coupons_applied, all in one transaction. Returns
--      { ok: true, changed } or { ok: false, failure: { code, ... } }.
--      Execute is granted to service_role ONLY.
--   5. Backfill: orders placed under the legacy single-code flow already
--      had coupons.uses incremented at submit time, so they are marked
--      coupons_applied with their code in coupon_codes. They have no
--      redemption rows; the release path falls back to the legacy code
--      for them (uses only - their budget share was never tracked).

-- ------------------------------------------------------------- coupons v2
alter table public.coupons drop constraint if exists coupons_kind_check;
alter table public.coupons
  add constraint coupons_kind_check
  check (kind in ('percent', 'fixed', 'percent_products', 'fixed_products',
                  'percent_highest', 'buy_x_get_y'));

alter table public.coupons add column if not exists name text;
alter table public.coupons add column if not exists campaign_name text;
alter table public.coupons
  add column if not exists product_ids text[] not null default '{}';
alter table public.coupons add column if not exists buy_qty integer;
alter table public.coupons add column if not exists get_qty integer;
alter table public.coupons add column if not exists get_percent integer;
alter table public.coupons
  add column if not exists shipping_discount_kind text not null default 'none';
alter table public.coupons
  drop constraint if exists coupons_shipping_discount_kind_check;
alter table public.coupons
  add constraint coupons_shipping_discount_kind_check
  check (shipping_discount_kind in ('none', 'percent', 'fixed', 'free'));
alter table public.coupons
  add column if not exists shipping_discount_value integer not null default 0;
alter table public.coupons add column if not exists min_items integer;
alter table public.coupons add column if not exists per_customer_limit integer;
alter table public.coupons
  add column if not exists first_order_only boolean not null default false;
alter table public.coupons add column if not exists max_discount_cents integer;
alter table public.coupons add column if not exists discount_budget_cents integer;
alter table public.coupons
  add column if not exists budget_used_cents integer not null default 0;
alter table public.coupons
  add column if not exists stacking_mode text not null default 'stackable';
alter table public.coupons
  drop constraint if exists coupons_stacking_mode_check;
alter table public.coupons
  add constraint coupons_stacking_mode_check
  check (stacking_mode in ('stackable', 'exclusive'));

-- ------------------------------------------------------------- submissions
alter table public.submissions
  add column if not exists coupon_codes text[] not null default '{}';
alter table public.submissions
  add column if not exists coupons_applied boolean not null default false;

update public.submissions
set coupon_codes = array[coupon_code], coupons_applied = true
where coupon_code is not null and coupon_codes = '{}';

-- ------------------------------------------------------- coupon_redemptions
create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons (id) on delete cascade,
  submission_id uuid not null references public.submissions (id) on delete cascade,
  discount_cents integer not null default 0,  -- merchandise + shipping discount granted
  released boolean not null default false,    -- true once a cancel gave the use back
  created_at timestamptz not null default now(),
  unique (coupon_id, submission_id)
);

alter table public.coupon_redemptions enable row level security;

drop policy if exists "coupon_redemptions: access via form" on public.coupon_redemptions;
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
-- Redemption writes happen server-side (service role) via the RPC below.

-- ------------------------------------------------- set_order_coupon_state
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
