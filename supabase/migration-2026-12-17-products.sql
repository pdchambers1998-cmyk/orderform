-- P1-10 product completeness: volume/size text, outbound links, and tag
-- badges on products. Everything variant-level (unlimited, low alert,
-- max/order, published, note, variant sale, per-variant bulk tiers) and
-- the Display settings (settings.product_display) live inside existing
-- JSONB, so they need no migration.
--
-- STATUS: written 2026-12-17, NOT RUN. Run in the Supabase SQL Editor
-- before the P1-10 build is exercised live: the builder's product save
-- writes volume_size/links/tags and will error until these columns
-- exist.
--
-- Run in the Supabase SQL Editor. Safe to re-run.

alter table public.products
  add column if not exists volume_size text,
  add column if not exists links jsonb not null default '[]'::jsonb,
  add column if not exists tags jsonb not null default '[]'::jsonb;
