# Fixes — launch-test round (2026-12-18)

Fixes for the bug log in LAUNCH-TEST-2026-12-18.md, from the MonoVial
Labs launch exercise. Numbers below are the log's numbers; the task
list's numbering is noted where it differs. No orders were placed and
no live booth data was changed by this round. Every item was verified
with `tsc --noEmit` (clean), `next build` (passes), and the node test
suites (54/54, including 11 new tests in lib/launch-fixes.test.mjs).

## HIGH

### #2 — New-product draft "pre-filled" with sample data
- Root cause: the draft itself was already blank (the Add product
  handler creates an empty name, no label, no variants, sold_goal
  null), but the editor dressed the blank fields in sample-data
  placeholders: the Name field's placeholder was literally "KLOW 80
  kit" and the Label field's was "Best seller", which read as
  pre-filled values. The "Sold goal 100" was the toggle's
  enable-default, and "$29" appears nowhere in the codebase.
- Fix: placeholders are neutral now ("Product name", "e.g. New
  arrival"); the blank-draft factory is extracted as `addProduct()`
  in ProductsEditor with a comment pinning the contract (blank name,
  no label, no variants, unlimited stock, Sold goal OFF).
- Files: components/builder-editors.tsx.

### #29 + #11 — Crypto checkout missing the TXID field
- Root cause: three layers all gated the TXID on a custom
  `verification_label`: the shared PaymentMethodsPanel rendered the
  field only when `selected.verification_label` was non-empty, both
  renderers' client validation required the value only when a label
  existed, and /api/submit enforced it only when a label existed. A
  method created in the rebuilt Payment Info panel starts with
  `verification_label: ""`, so a Bitcoin method whose confirmation
  resolved to "hash" showed no field and required nothing. (The
  buyer-side Pay & Upload Proof panel already keyed off the
  confirmation mode alone, which is why it behaved.)
- Fix: new `verificationLabelFor()` in lib/types.ts (custom label, or
  the platform default "Transaction hash / TXID" for hash methods).
  The panel renders the field whenever the effective label is
  non-empty; both renderers validate on the confirmation mode alone;
  the submit route requires the TXID for every hash method (pay-later
  still waives it) and names the effective label in the error.
- #11 (silent mode switch): PaymentMethodsEditor.changeType now
  compares the effective confirmation before/after a type change and
  shows a one-line amber note under the method when it flips
  ("buyers confirm with a transaction hash / TXID instead of a
  screenshot upload", or the reverse). Picking a confirmation
  manually in the select clears the note.
- Files: lib/types.ts, components/form-ui.tsx,
  components/CheckoutForm.tsx, components/PublicOrderForm.tsx,
  app/api/submit/route.ts, components/builder-editors.tsx.
  Tests: lib/launch-fixes.test.mjs (confirmation resolution).

### #12 — Free-shipping threshold missing from the UI
- Root cause: not a deletion, a burial. The controls lived inside
  SalesEditor's `{current.active && ...}` section, so they rendered
  only while a form-wide sale was switched on, AND the pricing
  engine's `saleFreesShipping` required `saleLive`. A seller wanting
  free shipping over $150 with no sale running had no path.
- Fix: the threshold is now its own always-visible "Free shipping"
  section in the Products > Sales tab (same settings keys:
  `settings.sale.free_shipping_enabled` /
  `free_shipping_threshold_cents`, which the engine already read),
  and the engine applies it whenever it is enabled and the
  after-discount merchandise total reaches it, sale or no sale. The
  buyer summary line reads "Free shipping" when no live sale names
  it. Trace: priceOrder -> saleFreesShipping (lib/pricing.ts) ->
  shipping zeroed + free_shipping_applied, which both renderers
  already display.
- Files: lib/pricing.ts, components/builder-editors.tsx.
  Tests: lib/launch-fixes.test.mjs (no-sale applies, below-threshold
  stands, disabled never applies, live sale unchanged).

### #23 + #28 — Checkout pre-fill leak ("Goal Check")
- Root cause (a), the real one: /api/submit carried a "fill-if-empty"
  stamp (P1-12): after a signed-in checkout, if the account's
  saved_buyer_info was completely empty, the order's entered buyer
  details were written into the profile. The sold-goal verification
  order was placed from a browser signed in as the booth owner with
  test details ("Goal Check", garyagent@muse.ai, 123 Test Street,
  Chicago); the stamp copied them into the owner's profile, and every
  later signed-in checkout on every booth pre-filled from it. The
  second sighting (#28) was the same signed-in profile in a fresh
  browser task, not a second leak.
- Root cause (b): checked and cleared. The group-buy renderer's
  checkout draft is localStorage keyed `orderform-draft:<slug>` (per
  booth, and resuming a draft is an explicit buyer action); the store
  cart is keyed `orderform-cart:<slug>` (per booth). No buyer-details
  storage is shared across booths. The leftover cart item in log #30
  is that per-slug cart working as designed inside one shared
  browser profile.
- Fix: the stamp is deleted from the submit route;
  `savedInfoFromCheckout` is removed from lib/saved-info.ts; the
  module doc now states the profile is written in exactly one place
  (account Settings). Checkout edits never wrote back, and now
  checkout submits never write either. No live data was edited: the
  test profile's already-stamped record is data, and it stays until
  its owner clears it in Settings.
- Files: app/api/submit/route.ts, lib/saved-info.ts.

## MEDIUM

### #24 (+ buyer log) — Duplicated payment labels
- Root cause: the radio row rendered three pieces that could all say
  the same words (logo chip with a title/aria name, the label, and a
  network span), e.g. label "Bitcoin" + network "Bitcoin".
- Fix: `paymentMethodDisplayLabel()` composes the buyer-facing name
  once (label, falling back to the type name; network appended in
  parentheses only when it is not already in the name). The radio
  row, the selected-method heading, and both confirmation-screen
  variants use it; the logo chip is decorative now (aria-hidden, no
  title), since the name beside it is real text.
- Files: lib/types.ts, components/form-ui.tsx. Tests included.

### #9 — MOQ Progress section missing on the Store/Grid page
- Root cause: Storefront.tsx never rendered non-product blocks; the
  moq_progress block only existed in the list renderer and the store
  checkout.
- Fix: the store page renders the section when a moq_progress block
  exists and there is anything to show (goal products or an MOQ):
  the same SoldGoalSection plus the cart LoadBar with the list
  renderer's labels.
- Files: components/Storefront.tsx.

### #14 — No hex input for Appearance colors
- Fix: a ColorField control (native well + hex text field that
  parses #RRGGBB, # optional, applying on every valid keystroke)
  replaces every color input in BuilderAppearance: Brand, Text,
  Surface (Quick design), Background color, Gradient end, Overlay
  color (Background), and Button/brand (Components). Text and
  Surface keep their Auto reset.
- Files: components/builder/BuilderAppearance.tsx.

### #15 — No product-columns setting
- Fix: `product_display.columns` (1 | 2 | 3 | null) in
  ProductDisplaySettings, resolved by resolveProductDisplay, a
  Default/1/2/3 control in Appearance > Quick design, and the store
  grid honors it (1 = single column, 2 = two, 3/unset = the previous
  responsive 2-then-3). The stale "not separately settable" note is
  gone.
- Files: lib/types.ts, components/builder/BuilderAppearance.tsx,
  components/Storefront.tsx. Tests included.

### #18 — Thank You heading
- Fix: `settings.thank_you_heading`, edited in Settings > Thank You
  Page beside the message, rendered as the success-screen heading in
  both renderers (falling back to "Order placed").
- Files: lib/types.ts, components/builder/BuilderSettings.tsx,
  components/PublicOrderForm.tsx, components/Storefront.tsx.

### #17 — Two description fields
- Root cause: the Form Header block's `subheading` and the form's
  `description` column are both rendered as "the description under
  the header" (every public surface renders
  `subheading || form.description`), but the two editors edited
  different stores.
- Fix: single source of truth = the header subheading. Settings >
  Publishing's Description field now edits the form_header block's
  subheading when a header section exists (with a hint saying so),
  and FormBuilder saves forms.description as the subheading's mirror
  (preview snapshots too), so the no-header fallback and external
  readers see the same text.
- Files: components/builder/BuilderSettings.tsx,
  components/FormBuilder.tsx.

### #13 — Coupon editor
- (a) Preview math: the review line prices its sample cart through
  the shared priceOrder and formats with formatMoney (cents-exact);
  the engine returns exactly 760 on the logged scenario (10% of
  $76.00), locked in by a unit test. The "-$7" in the log could not
  be reproduced from this code path; the likeliest source was a
  truncated read in the squeezed editor grid, addressed by (c).
- (b) Copy: the Name helper no longer claims the code is hidden; it
  says buyers never see the name and DO see the code when they
  apply it.
- (c) Layout: the Name/Code/Campaign/Type grid goes from 4 squeezed
  columns to 2, labels carry min-w-0, and the code input is
  monospace, so a full code is visible.
- Files: components/builder-editors.tsx. Test:
  lib/launch-fixes.test.mjs.

### #6 — Product/variant editor squeeze
- Fix: the variant editor renders inside a horizontal-scroll
  container at a 560px minimum content width, so its name/price and
  Stock / Low alert / Max-per-order rows keep their designed layout
  instead of clipping at inspector-panel widths; the product price
  row's three labels carry min-w-0.
- Files: components/builder-editors.tsx.

### #3 — Add-image-URL UX
- Fix: an empty photo slot renders a neutral "No image" placeholder
  (never a broken-image icon); the URL field is labeled via
  placeholder "Paste an image URL" + aria-label, and an explicit
  Apply button sits beside it (the field also still commits live and
  on Enter).
- Files: components/builder-editors.tsx.

### #22 — Grid description clamp
- Fix: store grid and stacked cards clamp descriptions at 4 lines
  instead of 2, so a short description (including a one-line
  disclaimer) shows whole.
- Files: components/Storefront.tsx.

### #25 — Variant quick-add + image click
- Fix: the quick-add button names what it adds ("Add 10 mg -
  $68.00", the first published variant and its current price) on
  both card layouts, and clicking a card's image opens the product
  detail/variant view (ProductGallery's onImageClick) instead of
  only the photo lightbox.
- Files: components/Storefront.tsx.

### #10 — Payment method editor contradictions
- Fix: the Network field renders only for crypto-type methods (or
  when a legacy value exists to edit); the Payment Info "Required"
  toggle's hint is state-aware ("On: buyers must choose a payment
  method..." / "Off: buyers can order without...").
- Files: components/builder-editors.tsx,
  components/builder/BuilderPanels.tsx.

### #8 — MOQ Progress dead state
- Fix: the builder canvas preview no longer renders "Minimum order:
  0 items" / "0 / 0" when no MOQ is set. It shows guidance instead:
  the goal products that will list publicly when any exist, or how
  to give the block public content. The MOQ > 0 preview is unchanged.
- Files: components/builder/BlockPreview.tsx.

### #20 — Publish copy
- Fix: one model stated identically in both places: a draft goes
  live with Save and publish (Settings > Publishing); once
  published, every save updates the live form immediately. The
  Publish tab's draft notice and header comment say the same, and
  "Discard unpublished changes" is relabeled "Discard unsaved
  changes" (it discards everything since the last save, which is
  what its confirm dialog already described).
- Files: components/builder/BuilderPublish.tsx,
  components/builder/BuilderSettings.tsx.

### #27 — Add product only at the top
- Fix: a second Add product button sits at the bottom of the
  product list (same handler).
- Files: components/builder-editors.tsx.

### #1 — Disabled Preview, no explanation
- Fix: the unsaved-booth Preview button now reads "Preview (save
  first)" with the title tooltip and an aria-label saying the same.
- Files: components/FormBuilder.tsx.

### #4 — Photo URL fields show only the tail
- Fix: each photo URL input carries the full URL as its title
  tooltip and flexes with min-w-0, so the whole value is one hover
  (or focus) away.
- Files: components/builder-editors.tsx.

## Round 3 — redesign follow-ups (#32-#35)

Follow-ups from the MonoVial redesign pass (log items 32-35 in
LAUNCH-TEST-2026-12-18.md). Same verification bar: `tsc --noEmit`
clean, `next build` passes, node test suites 65/65 including 11 new
tests in lib/round-3-fixes.test.mjs. No orders placed, no live booth
data edited; the data-side application (MonoVial's percent tiers,
the $150 threshold check) belongs to the follow-up browser pass.

### #32 — Categories did not render in the List layout
- Root cause: the list renderer (PublicOrderForm) never read
  `product.category` at all; only the store layout used it (filter
  chips, search, per-card eyebrow). The builder field was honestly
  labeled "Category (storefront mode only)".
- Fix: new `groupProductsByCategory()` in lib/types.ts groups the
  rendered product list by category in first-appearance order,
  products keeping their relative order inside a group, and the list
  renderer's products block now renders each group under a heading
  styled like the store layout's category presentation (uppercase,
  tracking-wide, semibold). The renderer groups AFTER its tags-first
  sort, so a pinned product pulls its category's shelf up with it
  and categories stay contiguous.
- The uncategorized rule (chosen and documented in the helper):
  uncategorized products always form the last group; it is headed
  "Other" ONLY when at least one real category exists (so the tail
  cannot be read as part of the last category). When nothing is
  categorized there is a single headless group, which renders
  byte-for-byte like the pre-fix flat list.
- The builder label is now just "Category" and the help text
  describes both layouts. The store layout's rendering code is
  untouched.
- Files: lib/types.ts, components/PublicOrderForm.tsx,
  components/builder-editors.tsx. Tests: grouping order, in-group
  order, "Other" rule, headless no-category case, no-Other case.

### #33 — Product-level bulk tiers were fixed-price only
- Root cause: `PricingTier` was `{ min_qty, price_cents }` and
  unitPriceFor's step 2 only knew how to reprice to a fixed unit
  price; the discount kinds existed solely on VariantBulkTier.
- Fix: PricingTier gains optional `kind` / `value` with the variant
  kinds and semantics ("percent", "fixed_each", "fixed_total";
  "fixed_price" is the explicit spelling of the legacy shape). New
  `productTierUnitPrice()` mirrors `variantBulkUnitPrice()` exactly
  (percent floored, $ off each rounded, $ off line total spread
  across the line's units floored per unit), and fixed_price keeps
  its Math.min semantics so a tier never raises the price over a
  live sale. Back-compat: a tier stored with no kind IS the legacy
  fixed-price tier (same stored shape, same pricing; one hardening:
  a negative legacy price, previously a save-validation error that
  could still price a line below zero, now simply never fires).
- Precedence implemented (and now documented in both unitPriceFor
  and lib/pricing.ts): the product tier set is the BASE tier set for
  every line of the product. Variant-less lines stop there; variant
  lines take the product-tier price first and the variant's own
  tiers discount on top, exactly as fixed-price product tiers
  already behaved under variant tiers. A variant with no tiers of
  its own is priced by the product tiers alone.
- Builder: the product tier rows carry the same kind selector as
  the per-variant editor (PRODUCT_BULK_KIND_OPTIONS), with the
  value control switching between a money input (fixed price /
  $ off each / $ off line total) and a percent input, sensible
  seeding when the kind changes, and a precedence note under the
  rows. Save validation checks the discount kinds (negative,
  over 100%, min_qty below 1) while legacy tiers keep the original
  negative-price check. Both public renderers summarize tiers
  through `pricingTierLabel()`, so a percent tier reads "5+ at 10%
  off" instead of a bogus fixed price; a legacy tier's wording is
  unchanged ("5+ at $22.00 each"). The pricing_tiers JSONB needs no
  migration; the schema.sql comment documents both shapes.
- Files: lib/types.ts, lib/pricing.ts, lib/save-validation.ts,
  components/builder-editors.tsx, components/PublicOrderForm.tsx,
  components/Storefront.tsx, supabase/schema.sql. Tests: percent
  tier on a variant-less product through unitPriceFor AND
  priceOrder, legacy fixed-price tier through both, min semantics
  against a live sale price, fixed_each/fixed_total math, the
  product-then-variant stacking precedence, tier labels.

### #34 — Saved-information Email could not be cleared
- Root cause: the read path, not the save. SettingsClient.saveSavedInfo
  persisted the cleared email correctly (`email: ""` in the stored
  record), but app/dashboard/settings/page.tsx backfilled the
  account email into initialSavedInfo whenever the stored email was
  empty ("the saved email defaults to the account email until the
  buyer sets their own"), so every reload showed the account email
  again and the clear looked undone.
- Fix: the settings page passes the parsed record through exactly
  as stored. The account-email default stays where the task allows
  it: at checkout, where checkoutPrefill already falls back to the
  account email when no saved email exists (unchanged). The
  Settings Email field gains a hint stating it is shown exactly as
  saved and that a blank field means checkout uses the account
  email.
- Files: app/dashboard/settings/page.tsx,
  components/SettingsClient.tsx.

### #35 — Free-shipping banner not visible below the threshold
- Trace: there was no offer banner. The only free-shipping surfaces
  were reactive: the summary's Shipping row flips to "Free" and the
  sale summary gains a "Free shipping" line, both only once
  priceOrder sets free_shipping_applied (threshold met). Nothing on
  either public renderer announced the offer up front, which is why
  the live check at a $24 subtotal saw nothing: the behavior the
  task's second branch describes ("already renders always") does
  not hold, so the first branch applies.
- Fix: new `freeShippingOfferCents()` predicate in lib/types.ts
  (enabled + threshold set — the same condition the engine zeroes
  shipping on; the engine now calls it too, so announcement and
  application can never drift). Both public renderers render
  "Free shipping on orders of $X or more." whenever the predicate
  returns a threshold: in the list layout in the products section
  beside the MOQ notice (same notice styling), in the store layout
  above the catalog under the MOQ/goal section (same styling). It
  shows at any subtotal, including an empty cart; once the
  threshold is met the totals still flip the Shipping row to
  "Free" as before.
- Files: lib/types.ts, lib/pricing.ts,
  components/PublicOrderForm.tsx, components/Storefront.tsx.
  Tests: the predicate's enabled/threshold/null cases.

## Deferred (log-only, per instructions)

- #5 Canvas blank-white flashes while the panel scrolls: not
  reproduced in code; no confident root cause.
- #16 Cover step for the store layout: a feature build, not a fix;
  the cover step remains list-layout only.
- #19 Slow first save (15-20s with a collapsed builder): no code
  change; likely first-insert + navigation cost, needs timing
  instrumentation before touching it.
- #21 Autosave: deliberate explicit-save model (matches the
  reference); not a bug.
