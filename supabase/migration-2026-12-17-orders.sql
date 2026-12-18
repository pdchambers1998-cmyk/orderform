-- Migration 2026-12-17: order operations pack (P0-4, see BACKEND-PARITY.md).
-- Run this once in the Supabase SQL Editor on a project that was set up with
-- an earlier schema.sql. Everything here is idempotent (columns use
-- "if not exists"; the status check is dropped and re-added with the wider
-- list), so a second run is harmless.
--
-- What this adds:
--   1. submissions.tracking_number: seller-entered tracking number(s), one
--      per line. Shown to the buyer in the shipped / tracking-added emails.
--   2. submissions.seller_notes: private seller-only notes on an order.
--      Never rendered on buyer-facing pages and never included in emails.
--   3. The submissions status check widens from the original five statuses
--      (new, paid, shipped, done, cancelled) to the reference 14-status
--      vocabulary: Received, On hold, Paid, Ordered from vendor,
--      In Production, Packing, Partially Shipped, Ready for pickup,
--      Shipped, Direct Vendor Shipped, Completed, Return Received,
--      Return Refunded, Cancelled. The stored slugs for the original five
--      are unchanged, so existing rows stay valid with no data rewrite.
--      Stock logic keys off 'cancelled' only; that invariant is untouched.

alter table public.submissions
  add column if not exists tracking_number text;

alter table public.submissions
  add column if not exists seller_notes text;

-- Drop whatever check constraint(s) currently guard submissions.status
-- (the inline check from schema.sql lands under the default name
-- submissions_status_check, but do not depend on the name), then re-add
-- the widened one.
do $$
declare
  con record;
begin
  for con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'submissions'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
  loop
    execute format('alter table public.submissions drop constraint %I', con.conname);
  end loop;
end $$;

alter table public.submissions
  add constraint submissions_status_check check (
    status in (
      'new', 'on_hold', 'paid', 'ordered_from_vendor', 'in_production',
      'packing', 'partially_shipped', 'ready_for_pickup', 'shipped',
      'direct_vendor_shipped', 'done', 'return_received', 'return_refunded',
      'cancelled'
    )
  );
