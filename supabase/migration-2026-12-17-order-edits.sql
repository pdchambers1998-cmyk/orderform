-- P1-11: Edit Order + seller manual discount.
--   submissions.adjustments   jsonb - the order's CURRENT seller-applied
--     adjustments: { seller_discount: {kind, value, discount_cents} | null,
--                    seller_coupon: {coupon_id, code, discount_cents} | null }.
--     Kept apart from the buyer coupon columns so seller-applied
--     discounts never blur into buyer redemptions (they also never
--     create coupon_redemptions rows: a seller-applied coupon bypasses
--     limits, and the redemption counters track buyer redemptions).
--   submissions.edit_history  jsonb - append-only array of edit
--     entries: { at, actor, actor_email, changes: [{field, label, from,
--     to}], total_before_cents, total_after_cents, buyer_notified }.
--     A jsonb column (not a table) because history is always read and
--     written whole with its order, never queried across orders.
--   replace_order_stock(...)  - the stock half of an order edit: swap
--     the quantities an applied order holds for a new set, atomically.
--
-- Until this runs, the app degrades gracefully: the edit route strips
-- the two new columns from its update and retries (the edit still
-- saves; only the adjustments record and history wait), and stock
-- replacement falls back to composing the existing
-- set_order_stock_state RPC (restore old, apply new, compensate on
-- failure). See lib/order-edit-server.ts and lib/stock-server.ts.

alter table public.submissions
  add column if not exists adjustments jsonb,
  add column if not exists edit_history jsonb not null default '[]'::jsonb;

-- ------------------------------------------------- stock replacement
-- Replace the stock quantities an order holds with an edited set, in
-- ONE transaction. p_old_items / p_new_items are jsonb arrays of
-- {product_id, variant_id, quantity} (variant_id may be null).
--
-- Semantics:
--   * The submission row is locked first; when stock_applied is false
--     (cancelled / never decremented) the call is a no-op success:
--     editing a cancelled order stays stock-neutral.
--   * Quantities aggregate per pool: a product pool and, separately,
--     each variant pool (the same two-pool model as
--     set_order_stock_state; an item contributes to both).
--   * Phase 1 checks every tracked pool BEFORE any count moves: the
--     new quantity must fit in (remaining + what this order gives
--     back). On failure the result names the pool and nothing has
--     changed. The checked deltas are staged in a temp table.
--   * Phase 2 applies the staged deltas (old - new) per pool;
--     untracked pools (stock_quantity is null) never move; counts
--     never go negative.
--   * stock_applied stays true throughout: this is neither a restore
--     nor a fresh apply, so the exactly-once flag discipline of
--     set_order_stock_state is preserved.
-- Returns jsonb { ok, changed } or { ok: false, failure: {...} } with
-- the same failure shape as set_order_stock_state.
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

  -- Phase 1: lock each involved product (ascending id order, the same
  -- lock order as set_order_stock_state), check its pools, and stage
  -- the deltas. Nothing outside the temp table changes in this phase.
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
