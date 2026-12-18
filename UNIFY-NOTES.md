# Unification + builder rework (Dec 18, 2026)

Three workstreams in one commit series: (1) group buy and storefront merged
into one booth model, (2) a drag-and-drop, de-cluttered builder, (3) booth
deletion. No database migration was needed (settings is JSONB) and none was
written. Nothing was pushed or deployed.

## 1. One booth model

- `settings.mode` no longer drives anything. The single layout choice is
  `settings.product_layout`: `"list"` (stacked order sheet, PublicOrderForm)
  or `"store"` (browsable store, Storefront).
- **Effective-layout rule** (`productLayout()` in lib/types.ts): the explicit
  `product_layout` wins; when absent, the legacy `mode` decides
  (`"storefront"` -> `"store"`, anything else -> `"list"`). Every form saved
  before this change renders exactly as it did: the Delta Provisions form
  (mode `group_buy`, no product_layout) resolves to `list`; the E2E
  Storefront (mode `storefront`) resolves to `store`.
- `formMode()` is still exported for back-compat, reimplemented as a thin
  wrapper over `productLayout()` (`"store"` -> `"storefront"`, `"list"` ->
  `"group_buy"`). The only remaining read of `settings.mode` in the codebase
  is the fallback inside `productLayout()` itself.
- `DEFAULT_SETTINGS` deliberately does NOT pin `product_layout`: pinning it
  would mask the legacy fallback whenever defaults are merged into state.
- Builder: the Form mode toggle is gone. A "Product layout" control writes
  `product_layout` (plus the derived legacy `mode`, so stale external readers
  stay consistent), and the store catalog layout (`store_layout`:
  stacked/grid) is always visible, labeled as applying to the Store layout.
- MOQ is universal: `settings.moq` (0/empty = no minimum) now applies in both
  layouts. The storefront skip in `app/api/submit/route.ts` was removed, and
  the store checkout (CheckoutForm) renders the `moq_progress` load bar and
  validates the minimum exactly like the list renderer. The load bar shows
  whenever MOQ > 0 (in the layout where the block sits, as before).
- Both renderers support the full feature set in both layouts: CheckoutForm
  already rendered every block except form_header/products (poll, fields,
  countdown, agreement, hidden, calculation, conditions, coupons, sale,
  payment methods, page breaks ignored by design in store checkout); the only
  gap was `moq_progress`, now rendered.
- `/store/[ownerId]` lists ALL of the owner's published booths regardless of
  layout (heading updated from "Stores" to "Booths").
- API: `/api/v1` forms create and update accept `product_layout`, either
  inside `settings` or as a top-level body field (top-level wins).

## 2. Builder: drag-and-drop + de-clutter

components/builder-editors.tsx `BlocksEditor` was restructured (the per-block
editor JSX moved verbatim into an internal `blockEditor()` used by the
inspector; verified byte-identical against the pre-change chunk):

- **Palette -> canvas drag**: all block types are draggable chips grouped as
  Form sections / Questions / Content blocks. Dropping on a canvas row
  inserts at the drop position with a visible emerald drop indicator
  (before/after follows which half of the row the pointer is in); a trailing
  dashed zone appends at the end. Click-to-add remains as a fallback
  (inserts after the selected block, else at the end). Singleton block types
  already on the form are disabled in the palette.
- **Canvas reorder by drag**: each collapsed row is draggable by its handle
  (whole row) with the same live drop indicator; the up/down buttons remain
  as a fallback. Native HTML5 drag events only, no new dependencies (mouse;
  touch drag is not supported by HTML5 DnD, addressed in section 4).
- **Collapsed canvas**: rows show only the drag handle, type label, a
  one-line summary, a Required flag, and up/down / Duplicate / Remove.
  Duplicate is new (fresh block id; agreement items get fresh ids too).
- **Inspector**: selecting a row opens that block's full editor (fields,
  style panel, conditional-logic editor, payment methods editor) in one
  panel: right column on desktop (sticky), below the canvas on mobile.
  Only one block's editor is open at a time.
- **Form-level sections**: in FormBuilder, Products / Shipping / Coupons /
  Promotions / Sale / Appearance / Settings are collapsible sections
  (Products open by default, the rest closed). Children stay mounted while
  collapsed, so editor UI state survives collapse/expand.
- No capability was removed: every block type, product editor field,
  payment/shipping/coupon/promotion/sale editor, style panel, and the
  conditions editor remain reachable exactly as before.

## 3. Booth deletion

- **Server**: `DELETE /api/forms/[id]` (session auth, following the
  /api/share pattern). It verifies the caller is the form's OWNER (a
  collaborator gets 403; the v1 API-key DELETE already existed and is
  unchanged).
- **Cascade check**: every form_id foreign key in supabase/schema.sql and
  the migrations is `ON DELETE CASCADE` (products, shipping_options,
  coupons, promotions, submissions, form_collaborators, form_reports;
  submission_items and coupon_redemptions cascade through their parents),
  so the route deletes the single form row and the database removes the
  rest.
- **Storage**: before the row delete, the route lists and removes the
  booth's objects in the private `payment-proofs` bucket under `<slug>/`
  (payment proofs) and `field-uploads/<slug>/` (File Upload field files).
  Slugs are globally unique, so both prefixes belong to that booth alone.
  Cleanup is best-effort: a storage failure does not block the delete.
- **Known leftover**: images in the public `product-images` bucket live
  under `<owner-id>/...` prefixes shared by all of the owner's booths
  (product photos, theme images, block images, payment QR codes), so they
  cannot be attributed to one booth and are NOT deleted with it.
- **Entry points**: (1) the My Booths dashboard list (now a client
  component, `components/BoothList.tsx`) shows a Delete action on booths
  the user owns only; (2) a Danger Zone section at the bottom of the
  builder, owner only. Both use a two-step inline confirm that names the
  booth and states that its products, orders, and settings are
  permanently deleted; a single click can never delete. After a
  dashboard delete the row disappears immediately (local state); after a
  builder delete the app redirects to /dashboard. The old footer
  "Delete form" button (window.confirm + direct client delete) was
  removed in favor of the Danger Zone.

## Verification

- `tsc --noEmit`: clean.
- `npm run build`: passes (all routes compile, including the new
  `/api/forms/[id]`).
- Layout resolution exercised directly against the compiled lib/types.js:
  8 cases pass, including both regression cases (legacy storefront ->
  store, legacy group buy -> list, explicit product_layout overriding a
  contradictory legacy mode, invalid product_layout falling back).
- Delta regression data: `hidden/delta-backup-2026-12-18.json` (mode
  `group_buy`, no product_layout, moq 0) resolves to the list layout,
  unchanged.
- NOT verified live (no deploy, per instructions): the builder drag
  interactions and the delete flow in a real browser, and a live order
  against a store-layout booth with an MOQ set. The Delta and E2E
  Storefront forms were not modified.

## 4. Builder: touch/pen drag (follow-up, same day)

Section 2's drag-and-drop was native HTML5 only, which never fires for
touch, so palette drag and row reorder did nothing on a phone. Added a
Pointer Events drag in `BlocksEditor` (components/builder-editors.tsx)
for touch and pen; mouse pointers are ignored by the new path and keep
the HTML5 drag exactly as before. Both paths set the same
`paletteType`/`dragIdx` refs and finish through the same `finishDrop()`,
so insert/reorder state updates exist once. The drop indicator behaves
identically (before/after by row half, trailing append zone); a floating
label ghost follows the finger and the source row dims during reorder.

- **Activation vs scrolling**: palette chips and the row drag handle
  (now a real button with an aria-label and a larger hit area) carry
  `touch-action: none`; everything else scrolls normally, including a
  scroll that starts on a row body. A press becomes a drag only after
  8px of movement, so taps still click-add / select, and the click that
  follows a finished or cancelled drag is swallowed so a drag never
  also adds or re-selects. Releasing a palette drag outside the canvas
  cancels (same as mouse); releasing a row drag past the canvas edges
  clamps to first/last. Holding the finger within 72px of a viewport
  edge auto-scrolls the page during a drag.
- **Geometry** is extracted to `lib/pointer-drag.ts` (threshold,
  drop-index-by-Y, palette-inside-canvas rule) with unit tests in
  `lib/pointer-drag.test.mjs` (`node --test lib/pointer-drag.test.mjs`).
  No new dependencies.
- **Phone row overflow fixed en route**: at 390px the canvas rows were
  596px wide (grid items could not shrink below row min-content), so
  up/down, Duplicate, and Remove sat off-screen. The canvas/inspector
  grid children now have `min-w-0` and rows `flex-wrap`, so the action
  buttons wrap under the label on narrow screens; desktop is unchanged.
  The one-line summary truncates hard on phones as a result.

Verification (local only, nothing pushed or deployed): `tsc --noEmit`
clean, `npm run build` clean, unit tests 4/4. The real `BlocksEditor`
was exercised in headless Chromium (production build, temporary local
harness page with sample blocks, removed before commit; Supabase env
blanked so nothing touched the live database) at 390x844 with CDP touch
events: palette drag inserted at the drop index exactly once with the
indicator and ghost visible mid-drag, row-handle drag reordered, a
palette drag released over the palette added nothing, tap-to-add, tap
row opens the inspector, up button, Duplicate, Remove, and page scroll
from a row body all worked; mouse HTML5 drag still reorders from both
the row body and the handle. Limits: this is Chromium with synthesized
touch, not a physical phone; iOS Safari pointer-event and long-press
behavior (callout/context menu are guarded, but unproven), pen input,
and the real builder page with auth and live data were not exercised.
