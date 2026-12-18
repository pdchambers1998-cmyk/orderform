-- Migration 2026-12-18: buyer self-service / unified accounts
-- (P1-12, see BACKEND-PARITY.md item 12). Run this once in the Supabase
-- SQL Editor on a project that was set up with an earlier schema.sql.
-- All adds are idempotent and there is no backfill.
--
-- What this adds:
--   submissions.user_id: the buyer's account when they checked out
--     signed in, stamped by /api/submit. Null on guest orders (and on
--     every order placed before this migration). Ownership of a
--     purchase is decided by the claim rule in lib/purchases.ts:
--     user_id match OR the order's buyer_contact email equals the
--     account's verified email (trimmed, case-insensitive). Contacts
--     that are not email addresses never auto-claim.
--   idx_submissions_user_id / idx_submissions_buyer_contact_lower:
--     the two halves of that lookup - My Purchases lists orders by
--     account id and by lower(buyer_contact), newest first per buyer.
--   profiles.saved_buyer_info: the account's saved checkout info
--     (the reference product's Saved Checkout Info): { full_name, email, phone,
--     address: { name, line1, line2, city, state, postal, country } }.
--     A jsonb column (not a table), the same storage pattern as
--     profiles.saved_payment_methods (P0-7): the record is always read
--     and written whole with its profile, never queried across users.
--
-- Access model: no new RLS policies. Buyer reads/writes of purchases
-- are server-mediated - the /dashboard/purchases pages and the
-- /api/purchases routes authenticate the user, load rows through the
-- service role, and enforce the claim rule (and, for edits, the
-- still-Received gate) in application code before touching an order.
-- The existing submissions policies (seller access via form) are
-- unchanged, so a buyer can never read or write an order through the
-- anon/RLS client directly.
--
-- Until this runs, the app degrades gracefully: the submit route
-- strips user_id from its insert and retries when the column is
-- missing (orders keep flowing; the stamp and the email-claim rule
-- still work), the purchases pages treat every order as unstamped
-- (email-claim only), and the Settings "Saved information" save
-- reports the missing column instead of saving.

alter table public.submissions
  add column if not exists user_id uuid references auth.users (id) on delete set null;

create index if not exists idx_submissions_user_id
  on public.submissions (user_id, created_at desc);

create index if not exists idx_submissions_buyer_contact_lower
  on public.submissions (lower(buyer_contact), created_at desc);

alter table public.profiles
  add column if not exists saved_buyer_info jsonb not null default '{}'::jsonb;
