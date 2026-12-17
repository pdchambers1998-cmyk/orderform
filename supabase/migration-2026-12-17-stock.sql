-- Migration 2026-12-17: stock decrement + restore on cancel (P0-3, see
-- BACKEND-PARITY.md). Run this once in the Supabase SQL Editor on a project
-- that was set up with an earlier schema.sql. The column adds and the
-- function are idempotent; the BACKFILL block is not (it converts existing
-- data to the new semantics) and must only run once, as part of this
-- migration.
--
-- What this adds:
--   1. submissions.stock_applied: true while an order's quantities are
--      decremented from stock. Flipped only by set_order_stock_state, in
--      the same transaction as the stock change, so decrement/restore each
--      happen exactly once per order.
--   2. submission_items.variant_id: which variant (products.variants JSONB
--      id) a line belongs to, so cancel can restore the right variant pool.
--      Older items have NULL and are matched by variant_name at runtime.
--   3. Backfill: semantics flip. Before this migration, stock_quantity was
--      a fixed supply number and availability was computed as supply minus
--      everything ever ordered. After it, stock_quantity is the REMAINING
--      count. Existing non-cancelled orders are marked stock_applied and
--      their quantities are subtracted once (floored at 0). Cancelled
--      orders free their stock, matching the new cancel-releases rule.
--   4. set_order_stock_state(uuid, jsonb, boolean): the atomic stock
--      adjuster. Locks the submission row and the affected product rows,
--      verifies every tracked pool before applying any delta (a guarded
--      check that cannot drive stock negative), applies product and
--      variant deltas, and flips stock_applied, all in one transaction.
--      Returns { ok: true, changed } or { ok: false, failure: {...} }.
--      Execute is granted to service_role ONLY: the anon/authenticated
--      roles must never be able to move stock directly.

alter table public.submissions
  add column if not exists stock_applied boolean not null default false;

alter table public.submission_items
  add column if not exists variant_id text;

-- ------------------------------------------------------------- backfill
-- (run-once: converts pre-existing orders to the decrement semantics)
update public.submissions s
set stock_applied = true
where s.status <> 'cancelled'
  and exists (
    select 1 from public.submission_items si where si.submission_id = s.id
  );

update public.products p
set stock_quantity = greatest(0, p.stock_quantity - coalesce(sold.qty, 0))
from (
  select si.product_id, sum(si.quantity) as qty
  from public.submission_items si
  join public.submissions s on s.id = si.submission_id
  where s.stock_applied and si.product_id is not null
  group by si.product_id
) sold
where sold.product_id = p.id
  and p.stock_quantity is not null;

-- Variant pools: historical items carry no variant_id, so match by name
-- within the same product.
update public.products p
set variants = (
  select coalesce(
    jsonb_agg(
      case
        when (v.elem ? 'stock_quantity')
          and (v.elem ->> 'stock_quantity') is not null
        then v.elem || jsonb_build_object(
          'stock_quantity',
          greatest(
            0,
            (v.elem ->> 'stock_quantity')::int - coalesce(sold.qty, 0)
          )
        )
        else v.elem
      end
      order by v.ord
    ),
    '[]'::jsonb
  )
  from jsonb_array_elements(p.variants) with ordinality as v(elem, ord)
  left join (
    select si.variant_name, sum(si.quantity) as qty
    from public.submission_items si
    join public.submissions s on s.id = si.submission_id
    where si.product_id = p.id
      and s.stock_applied
      and si.variant_name is not null
    group by si.variant_name
  ) sold on sold.variant_name = v.elem ->> 'name'
)
where jsonb_typeof(p.variants) = 'array'
  and jsonb_array_length(p.variants) > 0;

-- -------------------------------------------------- set_order_stock_state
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
