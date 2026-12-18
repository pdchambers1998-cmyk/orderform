-- Migration 2026-12-17: reference parity build (see PARITY.md).
-- Run this once in the Supabase SQL Editor on a project that was set up with
-- an earlier schema.sql. Safe to run more than once (idempotent).
--
-- What this adds:
--   1. products.image_urls: multiple gallery images per product. image_url
--      stays as the cover (the app keeps it in sync with image_urls[0]);
--      existing covers are backfilled into the array below.
--   2. submissions.order_number: short human-readable order code (#A1B2C3),
--      unique per form. Existing orders keep NULL (shown without a number).
--   3. submissions.buyer_first_name / buyer_last_name / buyer_username: the
--      split customer-info fields (buyer_name keeps the combined value).
--   4. submissions.payment_method / payment_verification: the structured
--      payment method the buyer picked and their TXID / cashtag for it.
-- Structured payment methods themselves live in the forms blocks JSONB
-- (payment_instructions block "methods"), and the cover-step wizard toggle
-- lives in the forms settings JSONB, so neither needs SQL.
-- The GRANT block at the bottom mirrors schema.sql (RLS stays in charge;
-- the grants only let the API roles reach the tables at all).

alter table public.products
  add column if not exists image_urls jsonb not null default '[]'::jsonb;

update public.products
  set image_urls = jsonb_build_array(image_url)
  where image_url is not null
    and (image_urls is null or image_urls = '[]'::jsonb);

alter table public.submissions add column if not exists order_number text;
alter table public.submissions add column if not exists buyer_first_name text;
alter table public.submissions add column if not exists buyer_last_name text;
alter table public.submissions add column if not exists buyer_username text;
alter table public.submissions add column if not exists payment_method text;
alter table public.submissions add column if not exists payment_verification text;

create unique index if not exists idx_submissions_form_order_number
  on public.submissions (form_id, order_number);

-- ------------------------------------------------------------------- grants
grant select, insert, update, delete on all tables in schema public
  to anon, authenticated, service_role;
grant usage, select on all sequences in schema public
  to anon, authenticated, service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant usage, select on sequences to anon, authenticated, service_role;
