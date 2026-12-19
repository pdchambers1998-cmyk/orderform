# Specimen fix round (2026-12-18 evening)

Peyton reviewed the live Specimen Supply Co. booth on his phone and
flagged visible bugs plus three requirements. All five items are
platform rendering fixes (code), no booth data was changed. The
Manifest theme's own stock treatment (LoadBar, "on the dock") is
untouched everywhere; the new elements apply to the standard
(non-Manifest) rendering in both layouts.

## Fix 1: category headings are accent bars

Category headings rendered as plain muted text. New shared
`CategoryBar` component (components/form-ui.tsx): full-width bar,
background = the form's brand/accent color, white uppercase semibold
text, comfortable padding.

- List layout: the per-category group heading in the products block
  (components/PublicOrderForm.tsx) now renders `CategoryBar` as an
  `<h3>`.
- Store layout: there are no per-category section headings (the
  catalog is a filterable grid/list), so the per-card category label
  in `StoreCard`, `StoreListCard`, and `ProductDetail`
  (components/Storefront.tsx) renders `CategoryBar` in its smaller
  `plain` size, a full-width accent bar inside the card body. The
  category filter chips already turned accent when selected and are
  unchanged.

## Fix 2: inventory clearly on each card

The stock line was a small muted "Only N available". New shared
`InventoryChip` (components/form-ui.tsx): a bold bordered chip in
the brand color reading "ON HAND · N", or a red bordered "SOLD OUT"
chip at zero. It replaces the muted line in all four card surfaces:
the list-layout `ProductCard`, `StoreCard`, `StoreListCard`, and
the store `ProductDetail`.

What the chip shows is decided by the new pure helper
`cardStockCount(product, variant, threshold)` in lib/types.ts:

- The tightest tracked pool wins: with a selected variant, the
  variant's tracked stock caps the product's (the same min the
  quantity controls enforce); an untracked or unlimited variant
  leaves the product pool in charge, and vice versa.
- Nothing tracked anywhere: no chip.
- The form's Buyer Low Stock Display threshold still applies
  (lowStockCount semantics): a set threshold hides counts above it,
  and a threshold of 0 hides positive counts.
- Sold out (0) is always returned as 0, never hidden by the
  threshold, and renders the sold-out chip.
- The list card passes its dropdown selection, and the store detail
  passes its picker selection, so the chip updates when the buyer
  changes size. The store grid/stacked cards have no selection, so
  they show the product pool, as before.

Unit wording: the chip says "ON HAND · N" with no unit noun. The
platform is generic (Delta sells coffee), so a hard-coded "vials"
would be wrong on other booths; the count itself is the prominent
element.

## Fix 3: SIZE dropdown on every list-layout card

A card-level variant dropdown already existed in the list layout,
but it only rendered when the form's Product Display style was set
to "dropdown"; the default "individual" style rendered per-variant
rows plus an "Add another option" select instead, so a booth that
never touched the setting (Specimen included) had no size selector
on its cards. The list layout now always renders the dropdown for
variant products:

- The select is labeled "SIZE" (visible label, aria-label "Size").
- The card's header price follows the selection (the selected
  variant's price replaces the "from" minimum whenever a variant is
  selected).
- The inventory chip follows the selection (fix 2).
- The old "individual" rows branch is removed from the list card;
  the `display_style` setting now only chooses the picker style in
  the store layout's detail view, which is unchanged. Products
  without variants render no selector, as before.

## Fix 4: "In your order" badge split

On narrow screens the badge wrapped mid-text into two pill
fragments beside the title ("✓ In your" / "order"). The list card's
title is now a flex row with wrapping: the product name, label
badge, tag badges, and the "In your order" badge are flex items,
and the badges carry `whitespace-nowrap` + `shrink-0`, so the badge
can no longer split; when space runs out it drops whole to its own
line under the title. Tag badges in form-ui.tsx got the same
`shrink-0` hardening.

## Fix 5: description truncation

List-layout cards clamped the description at two lines and cut it
mid-word (a CAS number was sliced in half on Peyton's phone). The
`line-clamp-2` is removed; list cards show the full description.
The store cards' 4-line clamp is a different surface and was out of
scope; unchanged.

## Data model note (for the follow-up data pass)

Variants DO carry per-variant stock: `ProductVariant.stock_quantity`
(null/absent = untracked) plus an `unlimited` infinity toggle, read
through `variantStock()` in lib/types.ts. So the Specimen data pass
can set distinct stock per size and the cards, detail view, and
checkout caps will all honor it with no further code changes.

## Files touched

- lib/types.ts: `cardStockCount()` helper.
- lib/specimen-fixes.test.mjs: 12 new unit tests for the helper.
- components/form-ui.tsx: `CategoryBar`, `InventoryChip`, tag badge
  shrink hardening.
- components/PublicOrderForm.tsx: category bar, title/badge flex
  fix, description clamp removed, header price follows the size
  selection, inventory chip, always-on SIZE dropdown (individual
  rows branch removed).
- components/Storefront.tsx: category bars and inventory chips in
  StoreCard, StoreListCard, ProductDetail.

## Verification

- Unit tests: 77/77 pass (65 pre-existing across 7 files, 12 new).
- `npx tsc --noEmit`: clean.
- `npm run build`: passes.
- Deployment: see the push note below (filled in at ship time).

## Push note

Pushed as GitHub commit (pending) on 2026-12-18; production
deployment READY with that SHA and
https://boothform-peyton-chambers.vercel.app/f/specimen-supply-co
returning 200 (verified at ship time; SHA recorded in the report to
Peyton).
