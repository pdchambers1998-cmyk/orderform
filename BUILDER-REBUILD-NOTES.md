# Builder Rebuild Notes

December 18, 2026. The booth builder was rebuilt to match the layout in
REFERENCE-BUILDER-AUDIT-2026-12-18.md: tabbed chrome, a Form Elements
rail, expanded live-preview canvas cards, side properties panels, and
one default template, "Standard". This is a chrome/interaction
rebuild: the block model, pricing engine, style panel, conditions
engine, and all saved data shapes are unchanged, so existing booths
(Delta, E2E forms) load with identical data and render identically in
public, apart from merge grouping when a seller merges sections.

Local commit series on top of 5cf0925 (not pushed, not deployed):

- 1cb41ab Builder model (lib/builder-model.ts + lib/types.ts fields)
- dc56d29 Editor extraction (BlockEditorFields, ProductDisplayEditor)
- 6f31d0d Public renderers + submit route + notify + order edits
- ac7bfc1 The builder itself (FormBuilder rewrite + components/builder/)
- c9621f0 Section spacing wired into both renderers
- 3eebf38 Post-rebuild fixes (coupon auto-refresh, "Placed as" typo)
- 5a27b17 Builder-model unit tests

## 1. Creation + Standard template

New booths start from standardBlocks(): Form Header, Products,
Name & Email, Address, Payment Info, Payment Proof, in that order.
MOQ Progress and Coupon Code are not on the default canvas. The new
form shows a template chooser (Standard / Blank) before first save;
Blank is header + products. Existing booths are untouched.

## 2. Builder chrome

Sticky top bar: back arrow, editable booth title (drives the slug
until the slug is edited by hand), Saved / Unsaved changes pill (from
the existing document-signature dirty tracking), Undo / Redo (redo
stack added; history snapshots now clear redo on new edits), Preview
(localStorage snapshot, as before), Save changes. Tabs: BUILD /
APPEARANCE / SETTINGS / PUBLISH. Every section of the old builder is
reachable in the new tabs; the dashboard form pages drop their own
headings and break out of the layout column so the three-pane builder
gets the full width.

## 3. Left rail (BUILD tab)

"Form Elements" panel with SECTIONS / FIELDS tabs and a search box.
Sections in audit order (Form Header, Products, MOQ Progress,
Name & Email, Address, Payment Info, Payment Proof, Coupon Code) with
IN USE badges. Clicking an unused section adds it at the end of the
last page; clicking an in-use section selects it and opens its
properties (singletons are never duplicated). Fields are grouped
BASIC (the audit's 22 names mapped onto our block types, plus our
Email + Confirmation field) and LAYOUT (Hyperlink, Divider, Image,
Section). Drag-and-drop works from the rail and between canvas cards
for mouse (HTML5) and touch/pen (the shipped pointer drag in
lib/pointer-drag.ts), including drop zones on merge groups.

## 4. Canvas cards

Blocks render as expanded cards whose bodies are inert live previews
of the actual public fields (components/builder/BlockPreview.tsx,
reusing components/form-ui.tsx renderers and the same config helpers
the public renderers use, so the preview cannot drift from the public
render). Card header: drag grip, type badge, block name (plus the
seller's label), Required/Optional pill (click toggles `required`
where the concept applies), Move to top / Move up / Move down
(contextual at page ends; moves never cross page breaks), Copy,
Delete (instant, no confirm). Below Name & Email, Address,
Payment Info, and Payment Proof cards, a "Merge into card above"
strip. Pages render as PAGE groupings with "+ Add Page" above,
between, and below, and "Remove Page" on pages 2+ (its blocks move
to the previous page, instant), built on the existing page_break
model via lib/builder-model.ts builderPages/addPage/removePage. The
group model and the page_break model compose: groups are runs inside
one page, and the move helpers refuse to carry a block or group
across a break (drag can still carry a block across a break, as the
old builder could; dropping a merged member out of its group
ungroups it first).

### Merge data representation

Two optional fields on Block, both additive and absent on all
existing booths:

- `group_id: string | null`: members of one merged card share the
  same generated id. Only CONSECUTIVE runs of 2+ blocks with the
  same group_id form a group (groupRuns in lib/builder-model.ts);
  a lone group_id is dissolved by the builder helpers.
- `group_name?: string`: stored on the first member (the anchor).
  Deleting or removing the anchor transfers the name to the next
  member; splitting clears both fields.

Public side (PublicOrderForm per page, CheckoutForm over the whole
list): a run of 2+ renders inside ONE card container; members render
without their own card chrome, and their section headings are
suppressed, with the group's name as the only heading when set.
This is audit effect-table row 6. Unmerged booths render exactly as
before because every block keeps its own card.

## 5. Right properties panel

Clicking a card or an in-use rail section opens
components/builder/BuilderPanels.tsx for that block:

- Form Header: title, description, header size, alignment, show
  logo + logo URL/upload, then the shared field editors.
- Products: tabs Products (the full existing product editor: photos,
  variants with sale/bulk/note, links, visibility, tags), Sales
  (pricing + promotions editors), Shipping (shipping options editor
  + Require Shipping Method, settings.shipping_required), Display
  (the extracted ProductDisplayEditor), Tags (show product tags,
  tags-first ordering). See the Sold goal gap below.
- Name & Email: the completeness toggles (show full name, show
  email, confirm email, show display name, show username, username
  platform presets). This lands the long-deferred Name & Email item:
  the public renderers and the submit route now honor the same
  config (lib/builder-model.ts customerInfoConfig); hidden name
  parts are neither rendered nor required nor sent, and the submit
  route's parity check is config-aware. A supplied display name is
  stored as a block answer so it shows on the order.
- Address: required toggle, accept-international (state becomes a
  free-text input), order-notes placement (in Address / in Name &
  Email / hidden, via show_order_notes), per-field required toggles.
  The submit route validates the same per-field rules.
- Payment Info: Methods tab (full method editor + saved-method
  import + "collect payment later" toggle) and Text tab (the How to
  pay text), plus Required. An optional payment block no longer
  forces a method choice at submit; chosen methods keep every
  existing hash/limit rule.
- Payment Proof: description (instructions), auto-mark-paid toggle,
  required. Auto-mark-paid surfaces on the seller's order detail as
  a one-click "Verify payment proof & mark Paid" action through the
  existing status route (it does not auto-change status on its own).
- Coupon Code: description, allow-multiple toggle, Manage Coupons
  opening the existing coupon engine.
- MOQ Progress: title, helper text (both now honored by the public
  MOQ bar), and the MOQ target (settings.moq).

Every panel ends with the STYLE section (StyleEditor) and the
CONDITIONAL LOGIC section (ConditionsEditor), as the reference does;
for field/content blocks those come from the extracted
BlockEditorFields, which ends with the same two sections.

## 6. Appearance tab

Sub-tabs per audit section 6, all driving the existing theme/settings
shapes: Quick design (theme presets grouped Core / Holiday /
Signature, brand color, text color, surface color, font, banner
image, product layout list/store, store catalog layout, product
image size, form width, section spacing, show product tags, hide
sold out, cover step, powered-by), Background (color / gradient /
image with overlay color and strength, blur, image opacity; new
FormTheme fields surface_color, text_color, form_width,
section_spacing, bg_overlay_color, bg_overlay_opacity, bg_blur,
bg_image_opacity, all optional and ignored by the public shell
unless set, so existing themes render identically), Components
(brand color for buttons, card radius and border style, surface/text
colors for the cart summary), Selected block (the block's
StyleEditor), Saved designs (save/apply/delete named designs in
localStorage, export design JSON, import design JSON).

## 7. Settings tab

Left menu mapped onto existing settings: Publishing (status toggle
via Save with draft/published, share link, title, custom slug,
description, discard unpublished changes = reload to the saved
state), Notifications (seller email notification toggle; Telegram
stays as configured on the form), Thank You Page (success message),
Confirmation Email (buyer confirmation email toggle,
settings.buyer_confirmation_email, honored by lib/notify.ts),
Payment Proof (the block's auto-mark-paid toggle, or an Add button),
Order Edits (settings.buyer_edits; enforced by the buyer edit route
and the My Purchases page), Limits (MOQ; currency is USD only, noted
in the panel), Security (cover step toggle; password/invite access
does not exist, noted honestly in the panel, no fake entry),
Integrations (link to account settings for API keys and saved
payment methods; collaborator invites for owners), Tools (duplicate
form, Reset to Standard with inline confirm, Delete Form danger
zone wired to the existing DELETE route).

## 8. Publish tab

Share Link (absolute public URL, copy, open, draft warning), QR
Code (generated image, Download PNG, Print), Embed (iframe snippet
+ copy), Share (email, Facebook, X, WhatsApp links). Saving
publishes: the existing single-representation model is kept, so
saving a published booth updates the live form; the status flag is
presented through the Publishing settings and this tab.

## Post-rebuild fix items (steer, same commit series)

- Coupon auto-refresh (major bug found by live re-verification):
  changing the shipping method silently dropped an applied coupon's
  discount while the chip stayed applied, and re-applying answered
  "That code is already applied." Both checkout renderers now
  re-price applied coupons automatically when the cart/shipping
  fingerprint changes: the decision lives in resolveCouponRefresh
  (lib/coupons.ts), which re-prices from a combined re-check, falls
  back to per-code solo checks to identify codes that genuinely no
  longer validate, removes those WITH a visible message naming the
  code and the reason, and keeps the first code on interaction-only
  failures. The already-applied guard refreshes instead of
  dead-ending when the snapshot is stale, and the stale-cart note
  now says the coupons are being re-checked. Unit checks:
  lib/coupon-refresh.test.mjs (6 tests).
- Typo: the buyer order header rendered "Placed asBug Hunt" (JSX
  whitespace collapse). Fixed with a template literal on the order
  detail page and the identical pattern on the purchases list page.

## Gaps vs the audit, with reasons

- Per-product "Sold goal" (Products > Tags and the MOQ Progress
  products list): NOT built in the rebuild round. Product rows have
  fixed columns and no JSONB catch-all in supabase/schema.sql, so a
  per-product goal needs a schema migration, and public pages cannot
  compute sold counts under the current RLS either. Per the task
  rule this item was stopped rather than forced; both panels carry
  an explanatory note. The booth-level MOQ (settings.moq) remains
  the progress driver, as today. CLOSED the same day once Peyton
  approved the migration: see "Sold goals (gap closure)" at the end
  of this file.
- QR generation uses the api.qrserver.com image service: the repo
  has no QR library and adding a dependency was out of scope. The
  panel degrades to a plain-link message if the image fails.
- Free-shipping message text and a phone product-column count have
  no backing settings today; the Appearance panel says so instead of
  offering dead controls (free shipping itself comes from
  Promotions, unchanged).
- Invoice / packing-slip profiles, published-version restore, and
  password/invite-only access do not exist in our data at all: no
  menu entries were faked for them (Security notes the access gap).
- Form-level import/export does not exist; only design JSON
  import/export (Appearance > Saved designs) was added. Noted in
  Tools.
- BlocksEditor (the old collapsed-rows editor) remains in
  components/builder-editors.tsx, now unused by FormBuilder; its
  extracted editors are what the new panels use. Left in place to
  keep this diff focused; a cleanup can delete it later.
- Reference anomalies deliberately NOT replicated: the variant
  price float bug, the broken product delete, the price-range
  summary lag, stock 0 with no public effect (our sold-out behavior,
  including the new hide-sold-out display option, is kept), the
  Payment Text tab having no public effect, and the builder preview
  brand-color mismatch (our previews use the same config helpers and
  form-ui renderers as the public pages).

## Verification

- npx tsc --noEmit: clean.
- npm run build: passes (all routes built, including /dashboard/forms/new,
  /dashboard/forms/[id], /f/[slug], /preview/[id]).
- Tests, all passing (31 total):
  - lib/pointer-drag.test.mjs: 4/4 (unchanged).
  - lib/fixes-round-2.test.mjs: 8/8 (unchanged).
  - lib/coupon-refresh.test.mjs: 6/6 (new).
  - lib/builder-model.test.mjs: 13/13 (new): Standard template
    shape and order, rail section order, merge/split/remove-anchor/
    delete-dissolve, group duplication, group moves and page-break
    refusal, move-to-top within a page, add/remove page semantics,
    customer-info config defaults, address per-field requirements.
- No SQL was run, nothing was pushed or deployed. Existing booths'
  saved data is untouched; every new field is optional and defaults
  to today's behavior when absent.

## Sold goals (gap closure, Dec 18, 2026)

Peyton approved the migration, so the one stopped gap above is now
built. Local commit series on top of ee97416 (not pushed, not
deployed; the migration file was NOT run by the builder - it is run
separately, verbatim, in the Supabase SQL editor, before deploy):

- b3c664c Migration + schema.sql fold-in
- efb784b Product.sold_goal type + lib/sold-goals.ts
- c173793 Builder wiring (product editor, MOQ panel, save, API)
- a7ff5ae Public renderers (fetch, cards, progress section)
- 5021568 lib/sold-goals.test.mjs, 12 tests

### The migration: supabase/migration-2026-12-18-sold-goals.sql

Exact contents, summarized: (1) `alter table public.products add
column if not exists sold_goal integer check (sold_goal is null or
sold_goal > 0)` - the per-product goal in units, NULL = no goal, no
backfill. (2) `create or replace function
public.product_sold_counts(p_form_id uuid) returns table
(product_id uuid, sold_quantity bigint)`, language sql, SECURITY
DEFINER, `set search_path = public`, stable: sums
submission_items.quantity joined to submissions for the one form,
product_id not null, status NOT IN ('cancelled',
'return_received', 'return_refunded') - the dead statuses from
lib/types.ts; every other status counts, including 'new'. (3)
`revoke all ... from public` then `grant execute ... to anon,
authenticated, service_role` (the stock RPC's revoke/grant style;
functions otherwise inherit PUBLIC execute). The same column,
function, and grants are folded into supabase/schema.sql for fresh
setups. The function exposes only product ids and aggregate counts
- no buyer data - because sold counts are public by design (they
render as bars on the public page); the order tables stay
anon-unreadable under RLS.

### What was wired

- Types/logic: Product.sold_goal (optional, like volume_size);
  lib/sold-goals.ts holds the pure half - productSoldGoal (floors,
  rejects null/0/negative/NaN), goalProducts, soldGoalProgress
  (sold floored at 0, pct clamped at 100, met/remaining),
  parseSoldCounts (bigint arrives as number or string; junk rows
  skipped) - plus fetchSoldCounts, which returns null on any RPC
  failure so pre-migration deployments render no bars at all.
- Builder: the product editor's Visibility & tags area (right after
  Tags) gains a Sold goal toggle (enabling sets 100, the audit
  default) and a Goal (units) input clamped to >= 1; draftToProduct
  and the Add-product draft carry the field. FormBuilder's save row
  writes sold_goal (same NOT-run-at-build-time pattern as P1-10),
  and API v1 form creation accepts it; duplicate copies rows
  wholesale, so goals carry automatically. The Products > Tags tab
  note and the MOQ Progress panel's stub note are gone: the Tags tab
  now points at the per-product toggle, and the MOQ Progress panel
  lists "Products in this progress bar" (name + goal) with the
  audit's empty state, "Turn on Sold goal for products to show
  per-product progress."
- Public: app/f/[slug]/page.tsx makes ONE server-side RPC call per
  render, only when a visible product has a goal, and passes
  soldCounts through PublicShell to both layouts; the builder
  preview does the same with the seller's authenticated client
  (RPC is granted to authenticated). Shared components in
  form-ui.tsx: ProductGoalBar (in-card bar; Manifest themes get the
  LoadBar treatment, others the neutral bar with "sold / goal" and
  a Goal reached note) and SoldGoalSection (title + helper + one
  named bar per goal product). In-card bars: list-layout
  ProductCard, store grid card, store list card, store detail
  modal. The MOQ Progress block in both renderers now renders the
  per-product section when goals and counts exist - heading =
  block Title or "Group Buy Progress", helper = block Helper Text
  or "Progress by product." - and, when a booth MOQ is also set,
  the existing cart load bar below it with its computed labels (the
  block's Title/Helper belong to the goal section then). With no
  goals the block renders exactly what it did before, and with no
  MOQ and no goals it renders nothing (audit rows 2, 15, 16).
  soldCounts null (RPC missing) hides every bar and the section:
  Delta and the E2E booths render byte-identically until the
  migration runs and a goal is set.
- Verification this round: npx tsc --noEmit clean; npm run build
  passes; tests 43/43 (pointer-drag 4/4, fixes-round-2 8/8,
  coupon-refresh 6/6, builder-model 13/13, sold-goals 12/12 new).

### Live verification owed after the migration runs and this deploys

1. In the builder, open a test product (Delta's Cypress Cutting
   Board is a good candidate), flip Sold goal on: the goal input
   appears at 100; set it to 10, save, reload the builder, confirm
   the goal persisted and the MOQ Progress panel (add the block if
   the booth lacks one) lists the product under "Products in this
   progress bar".
2. Open the booth's public page: the product's card shows a
   progress bar with the current sold count over 10 (Delta has
   historical orders, so the count may start above 0 - cancelled
   orders must not be in it), and the MOQ Progress block shows the
   "Group Buy Progress / Progress by product." section with the
   same bar. Check both layouts if the booth's layout is flipped.
3. Place a small real order for 1 unit of the goal product and
   reload the public page: the in-card count and the section count
   both move up by 1.
4. Cancel that order in the dashboard and reload: both counts move
   back down by 1 (dead statuses are excluded). Also spot-check a
   return_received / return_refunded transition if convenient -
   same exclusion.
5. Regression: Delta's public page with no goals set on any product
   renders exactly as before (no bars, no progress section, MOQ
   note/load bar unchanged), and the builder preview shows the
   same bars as the public page for a goal product.
