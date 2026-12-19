# Fixes: Vial-N-Go round (2026-12-18)

Two bugs found during the Vial-N-Go launch build, both fixed in code
(the booth's duplicated rows were cleaned by hand via Supabase REST
before this round; this round makes sure it cannot recur).

## Bug 1 (critical): builder re-saves duplicated products and shipping options

**Evidence.** Booth `vial-n-go` was saved 4 times during its build and
accumulated 40 product rows (4 identical bursts of 10) and 8
shipping-option rows (4 bursts of 2). Coupons (1 row) and blocks (on
the forms row) were not duplicated. The builder also intermittently
showed a save-failed error while the writes had in fact persisted.

**Root cause.** The save path is `FormBuilder.onSave` →
`syncCollection` (client-side, browser Supabase client), shared by all
four child collections. It had three compounding defects:

1. **Inserted ids were thrown away.** A draft with no `id` was
   inserted and the returned id was collected into a `keep` array the
   caller discarded (`void productIds`). The draft state never
   learned the ids, so on the next save in the same mounted session
   every one of those drafts was still id-less and was inserted
   again.
2. **Deletions were computed from a stale snapshot.** The "rows to
   delete" set was `initial` (the page-load props) minus the kept
   ids. Rows written by an earlier save in the same session are not
   in that snapshot, so they were invisible to the cleanup: never
   updated, never deleted, pure duplication.
3. **A partway failure stranded a committed burst.** A save performs
   dozens of sequential requests (one per row, per collection). If
   any request failed after earlier collections had committed (the
   source of the false "save failed" reports: the save HAD persisted,
   just not finished), the stranded rows fell into gap (2) and the
   seller's retry added another full burst on top.

Older booths were typically saved fewer times per session and were
reloaded (fresh props, real ids) between edits, which is why this
only surfaced on a long, save-heavy build.

**Fix.** Replace semantics, computed against live state, in a new
pure module `lib/collection-sync.ts` (`syncCollectionRows` over a
small `CollectionStore` interface; `FormBuilder` supplies the
Supabase adapter):

- The delete set comes from a **fresh read** of the form's stored row
  ids at save time (scoped by `form_id`), never from the page-load
  snapshot. Orphaned rows from any earlier attempt are collected.
- A draft whose id is actually stored is **updated in place**, so row
  identity survives saves (order items, shipping references, and
  coupon product references keep pointing at the same rows). A draft
  with no id, or an id the store does not hold for this form, is
  inserted fresh.
- `onSave` now **writes the persisted ids back** into the builder's
  draft state for all four collections and takes the saved-signature
  baseline from the post-save state, so the next save updates in
  place and the save pill reads "Saved", not dirty.

Net: saving N times, with or without failures in between, yields
exactly the submitted set.

**Tests.** `lib/collection-sync.test.mjs` (6 tests, in-memory store):
two consecutive saves of the same id-less payload yield a single set
(the reported bug); id write-back keeps row identity stable across
saves; a stranded burst from a failed save is collected by the next
save; dropped rows are deleted and kept rows updated; an unknown
draft id is inserted fresh rather than trusted; an empty payload
clears only that form's collection.

## Bug 2 (minor): percent coupon discounts truncated instead of rounding

**Evidence.** Coupon COMEAGAIN (10%) on a $38.99 subtotal showed
-$3.89. 10% of 3899 cents is 389.9, which rounds to 390 (-$3.90).

**Root cause.** Every percent-of-cents computation in the pricing
engine used `Math.floor`, systematically shaving up to a cent off
every percent discount (and surcharge).

**Fix.** One helper, `percentOfCents(baseCents, percent)` in
`lib/types.ts`, rounding half-up (`Math.floor(x + 0.5 + 1e-9)`; the
epsilon keeps exact-half cases safe against binary floating point).
All 12 floored sites were converted:

- `lib/pricing.ts`: coupon `percent`, `percent_products`,
  `percent_highest`, `buy_x_get_y`, and percent shipping discounts;
  `product_percent` and `buy_x_get_y` promotions; form-wide sale
  tiers; payment-method surcharge/discount percents.
- `lib/types.ts`: product and variant bulk-tier percents.
- `lib/order-edit.ts`: the seller manual percent discount.

Everything buyer-facing already delegates to the single engine
(`priceOrder`): both public renderers, the builder coupon preview,
`/api/coupon`, `/api/submit`, and the order-edit server path were
verified to call it, so the one conversion covers renderers and
submit alike. (The "$ off line total" tier spread still floors per
unit by design: it divides a fixed cent amount across units and is
not a percent computation.) No percent math exists in the SQL/RPC
layer.

**Tests.** `lib/percent-rounding.test.mjs` (8 tests): the pinned case
3899 @ 10% = 390 at the helper and end-to-end through `priceOrder`
(merchandise and `percent_products` coupons), percent shipping
discount (799 @ 10% = 80), a 10% bulk tier on a 3899 unit, payment
adjustments (+/-390), the seller manual discount, and the helper's
half-up/down boundary cases.

## Verification

- `npx tsc --noEmit`: clean.
- `npx next build`: passes.
- Full node suite: 99/99 (85 pre-existing + 8 percent-rounding + 6
  collection-sync).
