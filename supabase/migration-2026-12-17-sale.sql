-- Migration 2026-12-17: form-wide sale order breakdown (P0-5, see
-- BACKEND-PARITY.md). Run this once in the Supabase SQL Editor on a project
-- that was set up with an earlier schema.sql. Both column adds are
-- idempotent and there is no backfill: orders placed before the form-wide
-- sale existed simply have no sale.
--
-- The sale CONFIG itself needs no migration: it lives in the existing
-- forms.settings JSONB as settings.sale (one sale per form, saved
-- wholesale by the builder, priced by lib/pricing.ts).
--
-- What this adds:
--   submissions.sale_name: the live sale's name when it discounted the
--     order or freed its shipping (null otherwise), so the dashboard
--     order detail can show the sale as its own breakdown line.
--   submissions.sale_discount_cents: the discount the sale contributed,
--     already included in submissions.discount_cents.

alter table public.submissions
  add column if not exists sale_name text;

alter table public.submissions
  add column if not exists sale_discount_cents integer not null default 0;
