-- Migration 2026-12-17 (2): payment-proof uploads up to 25 MB.
-- The /api/upload-proof route now accepts files up to 25 MB (reference parity:
-- "JPG, PNG, GIF, WebP, HEIC, or HEIF (max 25MB)"). The payment-proofs bucket
-- was created without an explicit file_size_limit, so it inherits the
-- project's global storage limit; run this once in the Supabase SQL Editor
-- to pin the bucket's own limit at 25 MB (26214400 bytes). Idempotent.
-- NOT yet run on the live project as of 2026-12-17.

update storage.buckets
set file_size_limit = 26214400
where id = 'payment-proofs';
