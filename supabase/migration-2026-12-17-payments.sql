-- Migration 2026-12-17: payment method completeness + collect later
-- (P0-7, see BACKEND-PARITY.md). Run this once in the Supabase SQL Editor
-- on a project that was set up with an earlier schema.sql. All adds are
-- idempotent and there is no backfill: orders placed before P0-7 simply
-- have no adjustment and are not payment-due.
--
-- The payment METHOD config itself needs no migration: methods live in
-- the forms.blocks JSONB (payment_instructions block), and the new
-- per-method fields (type, logo, note, qr_url, transaction_limit_cents,
-- adjustment_kind/value, published) and the form-level
-- settings.request_payment_later ride that JSON.
--
-- What this adds:
--   submissions.payment_adjustment_cents: the chosen method's payment
--     adjustment (signed cents; positive = surcharge, negative =
--     discount), already included in submissions.total_cents, recorded
--     so the seller can reconcile what the buyer actually owes.
--   submissions.payment_due: true when the order was placed under
--     "Request payment later" with no proof or TXID attached, i.e.
--     payment is still outstanding.
--   profiles.saved_payment_methods: the seller's account-level saved
--     payment methods (a JSON array of PaymentMethod objects), reused
--     across forms from Settings and the builder.

alter table public.submissions
  add column if not exists payment_adjustment_cents integer not null default 0;

alter table public.submissions
  add column if not exists payment_due boolean not null default false;

alter table public.profiles
  add column if not exists saved_payment_methods jsonb not null default '[]'::jsonb;
