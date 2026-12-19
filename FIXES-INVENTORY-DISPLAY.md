# Inventory display: one count surface (2026-12-18)

## The change

Peyton's ruling: showing the inventory count in both the product
card's ON HAND chip and every variant picker option was redundant.
Counts now appear in exactly one place on buyer surfaces: the card's
ON HAND chip (`InventoryChip` / `cardStockCount`), which already
updates with the selected variant.

## What changed

- `variantStockSuffix()` in `lib/types.ts` no longer returns a count.
  It returns `" (Out of Stock)"` when the variant cannot be ordered
  and `""` otherwise. Availability still uses the effective stock
  (variant pool capped by the shared product pool), so a variant is
  marked out of stock when either pool runs dry, exactly as before.
- No component changes were needed: the three picker call sites
  (list-layout SIZE dropdown in `PublicOrderForm`, product-detail
  dropdown and pill picker in `Storefront`) already compose labels as
  name + price + suffix, and their `disabled` state comes from the
  unchanged `variantEffectivelyOutOfStock()`. Labels now read
  `5 MG · $38.99`, with ` (Out of Stock)` appended only when the
  variant is unavailable.
- The function's `lowStockThreshold` parameter no longer affects the
  result (there is no count left to threshold); it stays in the
  signature so callers compile unchanged, and the doc comment says
  so. The threshold still governs the chip via `cardStockCount`.
- Checkout and cart surfaces are untouched: quantities there are the
  buyer's own cart, not inventory display.

## Tests

- `lib/specimen-fixes.test.mjs`: the suffix block was rewritten to
  the new contract (in-stock variants yield no suffix under any pool
  combination or threshold; either pool empty yields the out-of-stock
  marker; the chip still carries the count for the same selection),
  plus two new tests composing the picker label exactly as the
  components do: an in-stock label is name and price only with no
  count text, and a sold-out label is still marked.
- Full suite: 111/111 (110 before; the rewritten block nets +1).
  `npx tsc --noEmit` clean; production build passes.
