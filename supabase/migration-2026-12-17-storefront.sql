-- Migration 2026-12-17: storefront mode.
-- Run this once in the Supabase SQL Editor on a project that was set up with
-- an earlier schema.sql. Safe to run more than once (idempotent).
--
-- What storefront mode needs:
--   1. products.category (below): the shelf/category name shown in the store.
--   2. The form mode itself ("group_buy" | "storefront") lives in the forms
--      settings JSONB, so it needs NO SQL: the app reads settings.mode and
--      defaults to "group_buy" when it is absent.
--   3. No new tables are created by this migration. The GRANT block at the
--      bottom mirrors the one in schema.sql; it is included so any project
--      that predates those grants gets them by running this file. RLS
--      policies remain the access control; the grants only let the
--      anon/authenticated/service_role roles reach the tables at all.

alter table public.products add column if not exists category text;

-- ------------------------------------------------------------------- grants
grant select, insert, update, delete on all tables in schema public
  to anon, authenticated, service_role;
grant usage, select on all sequences in schema public
  to anon, authenticated, service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant usage, select on sequences to anon, authenticated, service_role;
