-- Migration 2026-12-18: per-product Sold goals (builder rebuild gap,
-- see BUILDER-REBUILD-NOTES.md). Run this once in the Supabase SQL
-- Editor on a project that was set up with an earlier schema.sql.
-- Both adds are idempotent and there is no backfill.
--
-- What this adds:
--   1. products.sold_goal: the seller-set group-buy goal for one
--      product (units). NULL = no goal. When set, the public page
--      shows a progress bar inside the product's card and the
--      MOQ Progress block gains a per-product progress section
--      (audit section 3, effect rows 15-16).
--   2. product_sold_counts(p_form_id): SECURITY DEFINER RPC returning
--      (product_id, sold_quantity) for one form: the summed
--      submission_items quantities over that form's submissions
--      whose status is NOT a dead status. The dead statuses are the
--      ones lib/types.ts defines as terminal-negative: 'cancelled',
--      'return_received', 'return_refunded' (stock logic keys off
--      the same idea - a cancelled or returned order must not count
--      toward the goal). Every other status counts, including 'new':
--      a placed order is a sale for goal purposes even before the
--      seller marks it paid.
--
-- Why an RPC: submissions and submission_items are not readable by
-- the anon role (buyers must never see order rows), so the public
-- page cannot sum quantities under RLS. The function is DEFINER so
-- it can read the order tables, but it exposes ONLY product ids and
-- aggregate counts for the one form asked about - no buyer names,
-- contacts, addresses, amounts, or order rows. Sold counts are
-- public by design: they render as progress bars on the public page.
-- Execute is granted to anon and authenticated (the public page and
-- the builder preview both call it); the blanket revoke first keeps
-- the grant list exact (the go-live GRANT lesson: new objects need
-- explicit grants, and functions otherwise inherit PUBLIC execute).
--
-- Until this runs, the app degrades gracefully: the public page's
-- RPC call errors, the page renders with no goal bars and no
-- per-product progress section, and the builder's Sold goal toggle
-- saves into a column that is not there yet (the save reports the
-- missing column instead of writing).

alter table public.products
  add column if not exists sold_goal integer
  check (sold_goal is null or sold_goal > 0);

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
