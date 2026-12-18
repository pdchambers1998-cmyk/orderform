# OrderForm vs EZFormz: Backend Parity Assessment (public sources + interactive audit)

Date: 2026-12-17. Companion to `PARITY.md` (buyer-facing) and `DESIGN.md`.

## Method and limits

- **Public sources.** EZFormz help center articles (read in full, URLs cited
  per claim), the public OpenAPI document at https://ezformz.net/openapi.json
  (HTTP 200, 145,924 bytes, OpenAPI 3.1.0, API v2.2.0; 27 paths, 45 operations,
  40 component schemas), and https://ezformz.net/api-docs.
- **Interactive audit [A].** Completed 2026-12-17 (final report 3:20-3:33 PM
  CT), signed in as the account owner, read-only: no change was saved to the
  existing form; all experiments ran on one scratch form ("ZZ Audit
  Scratch"), deleted at the end. Full report:
  `EZFORMZ-BACKEND-AUDIT-2026-12-17.md`, cited below as (audit section).
  Sign-in note: Cloudflare Turnstile failed deterministically in the first
  browser (agent and user retries) and passed in a fresh browser environment
  on the first Continue (audit Provenance).
- Labels: **[V]** verified in a full public article or the OpenAPI document.
  **[S]** search-snippet only (article could not be opened; treat as
  unconfirmed). **[I]** inferred from schema shape; not documented behavior.
  **[A]** seen live in the interactive audit.
- **Audit column.** Every parity row now carries an Audit verdict:
  **CONFIRMED** (audit saw it, substance matches), **CORRECTED** (audit
  changes or replaces the public-source claim), **PARTIAL** (part confirmed,
  part untested), **NOT VERIFIED** (audit could not reach it, usually because
  the account has no orders). The audit is the primary source: where it
  corrects a [V]/[S] claim, the corrected version governs the queue.
- **Corrections the audit makes to this document** (detail in the Audit
  column): (a) coupon scheduling (start/end dates) does NOT exist in the
  live coupon editor (audit section 7, GAPS i); (b) the builder has NO
  autosave: "Changes are saved only when you click Save changes." (audit
  section 3); (c) the live field inventory is 22 basic field types + layout
  items + 8 singleton sections (audit section 3), not the 34-type OpenAPI
  enum; (d) order detail, the status workflow, and refunds remain
  UNVERIFIED: the account has no orders and the audit was read-only (audit
  section 10, GAPS a); (e) NO webhooks or Zapier exist: integrations are
  Airtable, Google Sheets, ChatGPT/Claude MCP, and API keys (audit
  section 11, GAPS b); (f) EasyPost/Shippo shipping and TaxJar/TaxCloud
  sales tax are ACCOUNT-level, outside the form builder (audit sections 6
  and 12); (g) buyer self-service exists: the confirmation email carries
  "Pay & Upload Proof", "Edit Your Order", and "View My Purchases" buttons
  (audit section 9).
- **Version skew warning:** `experimental.ezformz.net` articles run ~41 days old,
  `www.ezformz.net` equivalents ~16 days old. Known divergences: www pricing
  mentions payment-method surcharge/discount inside Pricing, the experimental
  full text does not; www Orders says inline P&L profit is available on Orders,
  experimental P&L says it is "temporarily paused." Inline-profit status is
  still unresolved: the audit could not settle it either (no orders).
- OrderForm status is from the codebase at `~/workspace/projects/ezform-mvp/`
  (Next.js 16.5.3 / React 19 / Supabase), file evidence cited per row. "Missing"
  means grepped and not found, not merely unnoticed.
- Sources that could not be read in full:
  https://www.ezformz.net/help/articles/payment-instructions and
  https://experimental.ezformz.net/help/articles/request-payment-balances
  (browser read failed, not retried). Payment-fee and collect-later detail
  below is therefore partly [S]; the audit confirmed the fee controls and
  the collect-later toggle live (audit section 5) but not the
  first-payment-only discount rule or the payment-link page mechanics.

## Headline numbers

| Surface | EZFormz [V] | OrderForm | Audit |
|---|---|---|---|
| Form settings properties | 27 (OpenAPI `FormSettings`) | 7 keys, one (`currency`) stored but never read (`lib/types.ts:151`) | NOT VERIFIED - audit did not enumerate the settings schema (Settings tabs seen, §11) |
| Theme properties | 13 top-level groups, ~60 leaf values (OpenAPI `ThemeSettings`) | 8 keys (`lib/types.ts:121`) | CORRECTED - UI is 5 areas (Quick design / Background / Components / Selected block / Saved designs), 14 component types (§8); the 13 OpenAPI groups do not map to UI groups |
| Block types | 34 in OpenAPI enum | 18 (`lib/types.ts:4-27`) | CORRECTED - live inventory: 8 singleton sections + 22 BASIC fields + 4 LAYOUT items + Add Page (§3) |
| Coupon properties | 19 create / 20 update (OpenAPI `CouponCreate`) | 9 fields (`lib/types.ts:288`) | CORRECTED - live editor is template-based (11 templates); no scheduling (§7, GAPS i) |
| Sale properties | 19 create / 20 update (OpenAPI `SaleCreate`) | No sale entity; 3 promotion kinds (`lib/types.ts:303`) | NOT VERIFIED - form-wide sale UI confirmed (§4 Sales), property count not enumerated |
| Product properties | 19 create / 23 full (OpenAPI `ProductCreate`/`Product`) | 16 fields (`lib/types.ts:197`) | NOT VERIFIED - editor fields confirmed in substance (§4), count not enumerated |
| Variant properties | 11 (OpenAPI `ProductOption`) | 4 (`id, name, price_cents, stock_quantity?`) | CONFIRMED in substance - name / price / stock / LOW ALERT / MAX-ORDER + Sale / Bulk / Note / Published (§4); count not enumerated |
| Order statuses | 14 [V] | 5 (`lib/types.ts:322`) | CONFIRMED - 14 statuses in the export popover (§10); names partially visible, list truncated at 'Pa...' in view |
| Collaborator roles | 6 built-in + Custom granular permissions [V] | 2 (`owner`, `collaborator`) | CONFIRMED - 6 roles + Custom in the per-form Collaborators modal (§12) |
| API | 45 operations incl. builder + P&L endpoints [V] | 28 route files, full REST v1, no builder/P&L endpoints | NOT VERIFIED - API Keys tab + 'View API Docs' seen (§11); operations not enumerated |

Recently built and confirmed in code (Dec 17): per-variant stock
(validation/display only, never decremented), cover pop-out step, method-based
payment confirmation, photo background/banner. Buyer accounts with saved info
remain a known gap (see Buyer accounts).

## Parity table

Status: **have** / **partial** / **missing**. Gap: S (days), M (1-2 weeks),
L (multi-week / new subsystem). Priority: P0 seller-blocking, P1 high value,
P2 nice, P3 defer.

### Builder workspace

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| 3-pane builder: left block palette, center canvas, right properties panel (edit-form-blocks) | partial: single scrolling page of stacked sections, no canvas (`components/FormBuilder.tsx`) | L | P1 | CONFIRMED - left SECTIONS/FIELDS panel, center canvas, right Properties slide-over (§3) |
| Live preview with public renderer incl. theme/pricing/coupons/page steps, no real order (edit-form-blocks) | missing: "View" link to published page only | M | P0 | CONFIRMED - Preview opens a full-width iframe under a 'Preview / Back to Editor' bar, renders the SAVED form, Submit disabled 'Preview only' (PREVIEW) |
| Drag blocks from palette to canvas position; grab-handle + Move to top/up/down; phone long-press (edit-form-blocks) | partial: HTML5 drag + up/down on blocks only; products/shipping/coupons/promos/variants have no reorder UI (`builder-editors.tsx:81`) | M | P1 | CORRECTED - drag from the grab handle did NOT reorder in the live test; the up/down and Move-to-top buttons did (§3). Palette click appends instantly; phone long-press not verified |
| Copy repeatable block; singletons cannot be copied (edit-form-blocks) | missing: no block copy (whole-form duplicate exists) | S | P2 | CONFIRMED - Copy inserts an identical block directly below, same label, no toast (§3) |
| Undo up to 30 grouped steps/session, Ctrl/Cmd+Z; Ctrl/Cmd+S save; Escape deselect (edit-form-blocks, save-recover-form-work) | missing: no undo, no shortcuts | M | P2 | PARTIAL - Undo exists and restores with an 'Undone' toast (§3); 30-step depth and the Ctrl/Cmd+Z, Ctrl/Cmd+S, Escape shortcuts were not tested |
| Inline text editing on canvas with formatting toolbar + Insert Link in header description (edit-form-blocks) | missing: plain inputs only | M | P2 | CONFIRMED - header rich-text toolbar on canvas (Font, Size, B/I/U/S, alignment, Font Color, Background, Properties) + Links / + Add Link in Properties (§3) |
| Explicit save, no autosave; atomic commit of settings/blocks/products/shipping/coupons/sales/stock; conflict = no silent merge; Check/Retry Save idempotent (save-recover-form-work) | partial: manual save, no atomicity or conflict detection across tabs | M | P1 | PARTIAL - no autosave CONFIRMED ('Changes are saved only when you click Save changes.', §3) and save-time validation blocks with inline alerts (§3); atomic commit / conflict behavior not verified |
| Templates: Save as Template / Load Template, 3 built-ins, load keeps products (reuse-backup-restore-forms) | missing | M | P2 | PARTIAL - Save as Template / Load Template in Settings -> Tools (§11) and 3 create-flow templates (§2) confirmed; 'load keeps products' not verified |
| Duplicate form: copies catalog/theme/promotions/thank-you, not orders/password/invite/Sheets (reuse-backup-restore-forms) | have: deep copy incl. products/shipping/coupons/promos, coupons reset | - | - | PARTIAL - Duplicate in the form card More actions menu (§2), owner-only (§12); copy-scope exclusions not verified |
| Download Backup v5 JSON, v1-v5 restore, owner-only full restore (reuse-backup-restore-forms) | missing | M | P2 | PARTIAL - Download Backup / Load backup into editor in Settings -> Tools (§11); v5 format and restore range not verified |
| Published versions with Restore version (reuse-backup-restore-forms) | missing: no version history | M | P2 | PARTIAL - 'Published versions' and 'Discard my unpublished changes' on the Publish tab (§11); restore flow not verified |
| Image upload or URL with server-side fetch-and-store copy (edit-form-blocks) | partial: upload + URL fields; URL is hot-linked, not fetched/stored [I from code] | S | P2 | PARTIAL - upload and URL both offered (§3, §4); server fetch-and-store of URL images not verified |
| Bulk product tools: paste-list Bulk Add, CSV import (create-only)/export, bulk select edits (bulk-manage-products) | missing | M | P1 | PARTIAL - Paste List, Import CSV, Download CSV template (§4); create-only semantics and bulk select edits not verified |

Sources: https://www.ezformz.net/help/articles/edit-form-blocks ,
https://www.ezformz.net/help/articles/save-recover-form-work ,
https://www.ezformz.net/help/articles/reuse-backup-restore-forms ,
https://experimental.ezformz.net/help/articles/bulk-manage-products

### Blocks / fields

EZFormz block enum (34) [V, OpenAPI]: form_header, products, moq_progress,
customer_info, address, payment_instructions, payment_proof, coupon, heading,
text, textarea, number, dropdown, radio, checkbox, multi_select, poll,
file_upload, agreement, hyperlink, divider, image, phone, currency, rich_text,
date, time, rating, page_break, calculation, hidden, slider, image_choice,
countdown, section.

OrderForm (18): 8 singletons (form_header, products, moq_progress,
customer_info, address, payment_instructions, payment_proof, coupon), 8 fields
(short_text, long_text, dropdown, checkboxes, radio, number, email, phone),
confirmation, text_panel.

Audit inventory [A] (audit section 3): SECTIONS (8 singletons): Form Header,
Products, MOQ Progress, Name & Email, Address, Payment Info, Payment Proof,
Coupon Code. FIELDS palette, BASIC (22): Heading, Agreement, Text Box, Short
Answer, Long Answer, Number, Dropdown, Single Choice, Checkboxes, Phone,
Price, Date, Time, Countdown Timer, Rating, Slider, File Upload, Image
Choice, Multiple Choice, Hidden Field, Calculation, Poll. LAYOUT: Hyperlink,
Divider, Image, Section, + Add Page. The OpenAPI 34-type enum above is
schema shape; the live palette is the governing inventory.

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| Singleton set identical to ours; question/content repeatable (sections-and-fields, edit-form-blocks) | have | - | - | CONFIRMED - same 8 sections (§3); Coupon shows no IN USE until used |
| Date, Time, Star Rating, Slider (min/max/step/start/show value), Currency Amount (reference only), File Upload (image, must finish pre-submit) (sections-and-fields) | missing all six | M | P1 | CONFIRMED - all six in BASIC (§3); Price helper: 'Reference amount only - does not add to the order total or Profit & Loss'; File Upload has NO type/size settings in the builder |
| Heading, Hyperlink (link-or-button, new tab), Divider, Image, Rich Text, Countdown Timer (visual only) (sections-and-fields) | partial: text_panel only; no heading/hyperlink/divider/image/countdown | S-M | P1 | CONFIRMED - Heading (BASIC), Hyperlink / Divider / Image (LAYOUT), Countdown Timer configured live with timezone list and 4-box canvas (§3) |
| Agreement: heading + separately styled items, each item recorded separately (sections-and-fields) | partial: confirmation is a single consent checkbox | S | P2 | PARTIAL - Agreement exists in BASIC (§3); styled items / separate recording not verified |
| Multi-select searchable; Checkboxes with quantity per option; Image Choice cards; Poll with aggregate results on Orders (sections-and-fields) | partial: dropdown/radio/checkboxes basic; no multi-select, per-option qty, image choice, poll | M | P2 | PARTIAL - Checkboxes, Multiple Choice, Image Choice, Poll all in BASIC (§3); searchable multi-select, per-option quantity, and poll aggregates not verified (no orders) |
| Page Break (multi-step pages), Collapsible Section, Section block (edit-form-blocks, conditional-logic; settings not documented in articles read) | missing (only 2-step cover) | M | P1 | CORRECTED - LAYOUT offers 'Section' and '+ Add Page' (§3); no 'Collapsible Section' item was seen, and neither's settings were opened |
| Merge/group fields: shared group title, one labeled box, member headings suppressed; groupable set enumerated (edit-form-blocks) | missing | M | P2 | PARTIAL - merge mechanism CONFIRMED ('+ Merge into card above' divider between blocks; per-field 'Merge with field above', §3); shared group title / suppressed member headings not verified |
| Name & Email: Show Full Name/Email/Display Name/Username, Confirm Email, username platforms (Telegram/Discord/WhatsApp/TikTok) kept separate in exports (sections-and-fields) | partial: customer_info fixed fields; buyer_username exists on submissions | S | P1 | CONFIRMED - Required / Show Full Name / Show Email / Confirm Email / Show Display Name / Show Username toggles + Username Platforms dropdown (§3) |
| Shipping Address: per-field required, international mode with Country/province wording (sections-and-fields) | partial: address block, US-shaped | S | P2 | CONFIRMED - per-field required toggles (Street, Apt, City, State, ZIP), Accept International toggle, Show Order Notes (§3) |
| Field validation beyond required (min/max/length/regex) | missing in ours; not documented for EZFormz either in articles read | ? | wait | CORRECTED - tested fields expose Label / Placeholder / Required / Merge / Style / Logic only; the Number field has NO min/max (§3). The 'wait' is resolved for EZFormz: no min/max/length/regex was seen |
| Buyer draft recovery in browser, account-scoped when signed in; Save form bookmark (sections-and-fields) | partial: group-buy draft autosave; no bookmark | S | P2 | NOT VERIFIED - neither buyer draft recovery nor the form bookmark was exercised (PREVIEW, GAPS) |

Sources: https://www.ezformz.net/help/articles/sections-and-fields ,
https://www.ezformz.net/help/articles/edit-form-blocks ,
https://ezformz.net/openapi.json

### Logic: conditional / calculated / hidden

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| Conditional Logic per field: earlier-field source only, ALL/ANY combine, operator sets by type (text equals/contains/starts/ends/empty; numeric adds gt/lt/gte/lte; date/time after/before), comparison control by source type incl. payment method, coupon applied, agreement checked (conditional-logic) | missing entirely (grep: only a comment) | L | P0 | PARTIAL - panel CONFIRMED verbatim: 'Show when ALL/ANY of these are true', + Add condition (§3); per-type operator sets not opened |
| Required field hidden by condition is skipped server-side; visibility is UI-only, not authorization (conditional-logic) | n/a | - | - | NOT VERIFIED - no order could be placed (read-only audit, §10) |
| Calculation field: formula over `{Field Label}` refs, display Number/Currency/Percent, not authoritative pricing (sections-and-fields) | missing | M | P1 | PARTIAL - Calculation exists in BASIC (§3); formula syntax and display modes not opened |
| Hidden Field: captures URL parameter, default value, not secret (sections-and-fields) | missing | S | P1 | PARTIAL - Hidden Field exists in BASIC (§3); URL-parameter capture not tested |

Sources: https://www.ezformz.net/help/articles/conditional-logic ,
https://www.ezformz.net/help/articles/sections-and-fields

### Products / variants / pricing

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| Variant: own price/stock/low-stock alert/Max-per-Order/visibility/sale window/bulk pricing/seller note; $0 = Free (products-and-variants) | partial: name/price/stock only; no max-per-order, low-stock, visibility, variant sale/bulk, seller note | M | P0 | CONFIRMED - price, STOCK, LOW ALERT, MAX/ORDER ('Maximum quantity...'), Published toggle, Sale, Bulk, Note (§4); helper: 'Leave stock empty for unlimited.' $0 = Free not verified |
| Stock actually reserved/decremented atomically at submit; cancel releases (pricing-discounts-coupons, order-statuses) | missing: validation/display only, never decremented (`app/api/submit/route.ts:235`) | M | P0 | NOT VERIFIED - no orders exist on the account (§10, GAPS a) |
| Low-stock: seller email/dashboard alert threshold, buyer "X left" label (default 5), restock "Notify me" email capture at zero (products-and-variants) | missing | M | P1 | PARTIAL - LOW ALERT per variant (§4) and buyer threshold CONFIRMED ('Buyer Low Stock Display' spin, default 5: 'Shows X left when stock is at or below this number. Use 0 to hide it.', §4) plus a 'Low stock warning' account event (§9); restock 'Notify me' capture was not seen |
| Product: up to 8 photos w/ alt text + featured + image size, up to 8 labeled links, emoji tags + legend, Volume/Size line, search, category tabs/collapsible categories (products-and-variants) | partial: gallery + category + label badge; no alt/size/links/tags/search-in-form (storefront has search) | M | P2 | PARTIAL - Photos 0/8 (+ Upload, Add URL), Links 0/8, Tags with defaults, Volume/Size line, image size + product search toggle (§4); alt text / featured flag not verified |
| Variant display Individual vs compact Dropdown, qty stepper or dropdown max 1-100 (products-and-variants) | partial: stepper only | S | P2 | CONFIRMED - Product Display Style Individual / 'Dropdown buy multiple'; Quantity Input Style 'Number Input / Dropdown preset' (§4 Display); the 1-100 cap was not seen |
| Sort products by name/price/stock or manual drag; categories manual/alphabetical (products-and-variants) | partial: array order, no reorder UI, no sort modes | S | P1 | NOT VERIFIED - no sort-mode control was seen in the product editor (§4) |
| Visibility: product/variant/category publish toggles + scheduled Show after/Hide after, rechecked at checkout (products-and-variants) | partial: product is_active only; no variant/category/schedule | M | P1 | PARTIAL - Published toggles for product and variant CONFIRMED (§4); scheduled Show after / Hide after not seen |
| Product Required, Fixed quantity 1 per variant (products-and-variants) | missing | S | P2 | NOT VERIFIED - not seen in the product editor (§4) |
| Sold goal / MOQ Progress display-only, selected goal products (products-and-variants) | partial: moq_progress from form MOQ; no per-product sold goal | S | P2 | CONFIRMED - MOQ Progress block: per-product Sold goal, 'display-only and does not affect ordering' (§3); MOQ Progress dashboard widget (§1) |
| Sale price with start+end window at product or variant level; product-level promo owns catalog, variant ignored; sale vs bulk mutually exclusive per level (pricing-discounts-coupons) | partial: product sale_price + sale_ends_at only, no start, sale ignored on variants | S | P1 | CORRECTED - variant sale panel has SALE PRICE + SALE ENDS only, no start (§4); Starts/Ends exist on the form-wide sale (§4 Sales); product-level Product Sale / Product Bulk chips did not reveal fields in the observed view (GAPS h) |
| Bulk tiers: percent off / $ off each / variant-only $ off line total (pricing-discounts-coupons) | partial: min_qty -> unit price tiers only | S | P1 | CONFIRMED - variant Bulk panel: tier 'Buy [5] = [10] [% off]' with '% off', '$ off each', '$ off line total' (§4) |
| Shared inventory counts across forms via Inventory (products-and-variants) | missing | L | P3 | NOT VERIFIED - an Inventory nav/widget exists (§1); cross-form shared counts not tested |
| SKU / cost / weight | missing in ours; EZFormz costs live in P&L only, no SKU documented [V] | - | - | CONFIRMED - no SKU field and no digital/downloadable option in the product editor (§4, GAPS d); costs live in P&L (§10) |

Sources: https://experimental.ezformz.net/help/articles/products-and-variants ,
https://experimental.ezformz.net/help/articles/pricing-discounts-coupons ,
https://ezformz.net/openapi.json

### Sales / coupons / promotions

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| Form-wide sale: active/name/starts/ends, subtotal tiers and/or quantity tiers, greatest benefit wins, interaction modes (better-of / stack / replace catalog promos) (pricing-discounts-coupons, run-sales-promotions) | missing: promotions are product_percent/bundle/buy_x_get_y only | L | P0 | CONFIRMED - Sales tab: 'Form-wide sale active' toggle, Sale name, Starts/Ends, Subtotal tiers + Add, Quantity tiers + Add, interaction dropdown present (its option list was inferred, not opened), 'Allow coupons and advanced offers while this sale applies', Advanced automatic offers (§4) |
| Free-shipping threshold in Sales: default free method, paid-upgrade toggle, qualifying-subtotal rules, add-ons stay paid (pricing-discounts-coupons) | missing (grep: 0 hits) | M | P0 | PARTIAL - Free shipping threshold toggle CONFIRMED (§4 Sales); default-method / paid-upgrade / qualifying-subtotal rules not opened |
| Multiple coupon codes: Allow Multiple = up to 5, else replace (sections-and-fields) | missing: single coupon_code end-to-end | M | P1 | PARTIAL - Allow Multiple Coupon Codes toggle CONFIRMED with copy 'When off, applying a new coupon replaces the current one.' (§7); the 'up to 5' cap was not seen |
| Coupon limits: schedule window, total + per-customer uses, first-order-only, per-order cap, total budget, campaign label, stacking mode stackable/exclusive (create-coupon-codes, OpenAPI CouponCreate 19 props) | partial: min subtotal, max uses, expiry, active only | M | P0 | CORRECTED - NO schedule window (start/end dates) exists in the live coupon editor (§7, GAPS i), whatever the help docs said. Editor shows Min eligible items / Min eligible purchase; total + per-customer uses, first-order-only, per-order cap, budget, campaign, stacking mode not verified (Simple editor; the Advanced setup toggle was not explored) |
| Coupon scope: qualify/exclude categories/products/variants, min qty and/or subtotal, reward same/different pool (pricing-discounts-coupons) | missing | L | P1 | CONFIRMED - 11 coupon templates incl. Percentage/Fixed off selected products, off highest-priced item, off each selected item (§7) |
| Advanced automatic offers (no code): lowest/highest-priced N, Buy X Get Y repeatable, best-value qty tiers, gift-with-purchase, multi-group bundle 2-20, shipping discount, surcharge waiver (pricing-discounts-coupons) | partial: buy_x_get_y + bundle + product_percent, no schedule/cap/min-subtotal | L | P1 | CONFIRMED - 'Advanced automatic offers' + 'Manage Automatic Sale Offers' (§4 Sales) and templates: Buy X Get Y, Buy more save more, Gift with purchase, Build a bundle, Spend X receive Y off (§7) |
| Atomic reservation of use/budget/stock at submit; cancel/delete releases; refunds do not free a use; stale cart price-change review (pricing-discounts-coupons) | partial: uses incremented server-side; no budget/stock reservation, no release on cancel | M | P1 | NOT VERIFIED - no orders (§10, GAPS a) |
| Seller manual discount / saved coupon on existing order with limit bypass, recorded seller-applied (pricing-discounts-coupons) | missing: no order editing at all | M | P1 | NOT VERIFIED - no orders (§10, GAPS a) |

Sources: https://experimental.ezformz.net/help/articles/pricing-discounts-coupons ,
https://www.ezformz.net/help/articles/run-sales-promotions ,
https://experimental.ezformz.net/help/articles/create-coupon-codes ,
https://ezformz.net/openapi.json

### Payments

Both are manual/off-platform: EZFormz is not a processor and takes no cut [S,
homepage]; OrderForm has no gateway dependency at all.

| EZFormz feature | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| Structured method cards: rail, destination, buyer note, logo, QR image, usage limit, flat/% surcharge or discount [V sections-and-fields; discount detail S] | partial: label/network/address/instructions/verification/confirmation; no logo/QR/usage limit/fee | M | P0 | CONFIRMED - method dropdown Venmo / Cash / Cash App / PayPal / Zelle / Wise / Zeno / Crypto / Custom; Logo dropdown; QR upload or URL; Optional note; Transaction limit; Payment adjustment (§5). Shape is username-based; no 'rail' concept was seen |
| Method hidden without deleting; at usage limit stays visible disabled "Usage limit reached" [V] | missing | S | P2 | PARTIAL - Published toggle per method CONFIRMED (§5); the buyer-side disabled 'Usage limit reached' state not verified |
| Payment adjustment in authoritative total; surcharge each payment, discount first payment only [S] | missing: no fees anywhere; total = subtotal - discounts + shipping | M | P0 | PARTIAL - adjustment control CONFIRMED: None / Surcharge (%) / Surcharge ($) / Discount (%) / Discount ($) (§5); the each-payment vs first-payment rule not verified |
| Per-form transaction limit per method [S] | missing | S | P2 | CONFIRMED - Transaction limit spin with '0 means unlimited.' (§5); upgrades the [S] claim |
| Collect later / Request payment: preference-only at checkout, bearer payment-link page (30-min immediate / 7-day seller-sent), balance = expected total minus confirmed received, bulk requests [S; buyer-side V] | missing | L | P1 | PARTIAL - 'Request payment later' toggle CONFIRMED: 'Let buyers place orders now and request payment later.' (§5); the bearer payment-link page, 30-min / 7-day windows, and bulk requests not verified |
| Saved payment methods in account, copied per form (not live-linked) [V manage-account-preferences] | missing | S | P2 | CONFIRMED - Account -> Payments saved payments + add modal (§5); note the account modal's method list lacks Cash while the builder list has it. Copy-not-live-linked behavior not verified |
| Payment Proof: 25 MB image, TXID, add later from My Orders, Proof verified, optional auto-mark Paid [V] | partial: proof upload 25 MB + TXID/hash-or-screenshot; no add-later, no verified flag, no auto-paid | S | P1 | CONFIRMED - Payment Proof section: Required toggle, 'Mark Proof verified in Orders after you review the buyer's evidence.', 'Auto-mark order Paid when you verify payment proof' toggle (§3); buyer field 'JPG, PNG, GIF, WebP, HEIC, or HEIF (max 25MB)' (PREVIEW); add-later path is the confirmation email's 'Pay & Upload Proof' button (§9) |
| Tax | missing in ours; EZFormz has Sales Tax sync mentioned in transfer checklist [V collaborate-transfer-forms], detail unread | ? | wait | CORRECTED - sales tax is ACCOUNT-level (Account -> Sales Tax, §12): TaxJar / TaxCloud, API token (AES-256-GCM), send triggers 'Paid and confirmed (recommended) / As soon as placed / When shipped / Completed', cancelled/refunded orders automatically reversed. Not a form-builder feature; resolves the 'wait' |

Sources: https://experimental.ezformz.net/help/articles/sections-and-fields ,
https://www.ezformz.net/help/articles/payment-instructions [S only] ,
https://experimental.ezformz.net/help/articles/request-payment-balances [S only] ,
https://www.ezformz.net/help/articles/manage-account-preferences

### Shipping

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| Standard method (pick one) vs Add-on (stacks: signature/insurance/handling), Required, Allow Multiple, Max Qty 1-99, Auto-select, Require Shipping Method toggle (shipping-options) | partial: flat-rate options only, no add-on type/required/qty | M | P1 | PARTIAL - Type Standard / Add-on, Require Shipping Method toggle, Auto-select toggle CONFIRMED (§4 Shipping); Allow Multiple and Max Qty were not seen. Copy: 'Shipping methods + add-ons shown inside the order summary above Total on the live form.' |
| Quote-after-order: $0 at checkout, seller enters final amount in Edit Order, never auto-free (shipping-options) | missing | S | P2 | PARTIAL - 'Quote after order' toggle on the shipping option CONFIRMED (§4); the Edit Order amount entry not verified (no orders) |
| EasyPost/Shippo label purchase: rates, package presets, return address, batch ship (EasyPost), combined print <=100, cancel label/refund, tracking sync + email (easypost-shippo-labels) | missing entirely | L | P1 | CORRECTED - carrier labels are ACCOUNT-level (Account -> Shipping, §6), not in the form builder: EasyPost (USPS/UPS/FedEx/DHL) or Shippo, API key 'stored securely (AES-256-GCM encrypted)', From Address, Package Presets. Batch/combined print not verified |
| Tracking numbers: one per line, save marks Shipped + privacy-safe tracking email (order-statuses) | missing (grep: 0 hits) | S | P0 | NOT VERIFIED - no orders (§10, GAPS a); a 'Tracking added' notification event exists (§9) |
| FedEx / Pirate Ship CSV workflows [S] | missing | M | P3 | NOT VERIFIED - not seen; FedEx appears only as an EasyPost carrier (§6) |

Sources: https://www.ezformz.net/help/articles/shipping-options ,
https://www.ezformz.net/help/articles/easypost-shippo-labels ,
https://www.ezformz.net/help/articles/order-statuses

### Orders / dashboard

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| 14 statuses: Received, On hold, Paid, Ordered from vendor, In Production, Packing, Partially Shipped, Ready for pickup, Shipped, Direct Vendor Shipped, Completed, Return Received, Return Refunded, Cancelled (order-statuses) | partial: 5 (new/paid/shipped/done/cancelled) | S | P0 | CONFIRMED - 14 statuses listed in the export popover (§10); names partially visible in view, truncated at 'Pa...' |
| Orders page: search/filters across pages, status tabs, sort modes, Archived view, Edit Requested tab, unverified-payments and outstanding-payment-link filters (manage-orders-and-bundles) | partial: list + revenue total + CSV; no search/filter/sort/pagination/bulk in UI (API has status+pagination) | M | P0 | NOT VERIFIED - only the empty state ('No orders yet / Orders will appear here when customers submit them.') and the export popover were reachable (§10, GAPS a) |
| Bulk actions: status, archive, delete (type DELETE), payment request, documents, tracking, bundle (manage-orders-and-bundles) | missing | M | P1 | NOT VERIFIED - no orders (§10, GAPS a) |
| Seller notes per order (prints as Fulfillment Note, disable per document profile) (manage-orders-and-bundles) | missing: buyer_notes only | S | P0 | NOT VERIFIED - no orders (§10, GAPS a) |
| Edit Order: items/qty/buyer/address/shipping/notes/fields, server recalc, optional notify/request-payment, custom charge [S detail, V existence via pricing article] | missing: order detail read-only except status | L | P0 | NOT VERIFIED - no orders (§10, GAPS a) |
| Buyer edit requests with approve/reject/approve-and-request-balance; settings for additions-only, post-close fields (OpenAPI settings: allow_edit_requests etc.) [V schema, S flow] | missing | L | P2 | PARTIAL - 'Edit request submitted' / 'Edit request decided' notification events (§9) and the buyer email's 'Edit Your Order' button (§9) CONFIRMED; the approve/reject flow not verified |
| Order messaging thread + Resend Email, Status History, report buyer abuse (manage-orders-and-bundles) | missing | M | P2 | PARTIAL - Messages widget (§1), 'Order message received' event (§9), and the Fulfill-orders grant 'Message buyers' (§12) CONFIRMED; the thread UI not verified |
| Bundles: pack/ship group 2-100 same-form orders, label, per-member status/tracking/print (manage-orders-and-bundles) | missing | L | P3 | CORRECTED - no bundle pack/ship management was seen anywhere; 'Build a bundle' exists only as a coupon template (§7, GAPS d) |
| Invoices / packing slips with document profiles (manage-orders-and-bundles) | missing: no invoice/receipt PDF | M | P1 | NOT VERIFIED - no orders (§10, GAPS a) |
| Product summary + payment totals + duplicate-TXID check + poll results on Orders (manage-orders-and-bundles) | partial: CSV export 27 cols | M | P1 | PARTIAL - 'Show payment totals' toggle revealing CRYPTO / NON-CRYPTO cards with BREAKDOWN disclosures CONFIRMED (§10); product summary, duplicate-TXID check, poll results not verified |
| Dashboard: 17 widgets, up to 16 tabs, form-card stat picker 1-5 of 9 stats (customize-dashboard) | partial: form list with order counts + role badge | L | P2 | CONFIRMED - 'Customize dashboard' lists 17 addable widgets by name (§1); form-card STATS SHOWN picker with 9 stats (§2). 'Up to 16 tabs' not verified; '+ Add a tab' produced no visible panel (GAPS g) |
| Customers view / repeat-customer rollup (customize-dashboard) | missing: no customer list/CRM | M | P2 | PARTIAL - Customers nav + widget CONFIRMED (§1); repeat-customer rollup detail not verified |

Sources: https://www.ezformz.net/help/articles/manage-orders-and-bundles ,
https://www.ezformz.net/help/articles/order-statuses ,
https://www.ezformz.net/help/articles/customize-dashboard

### Collaborators / permissions

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| 6 built-in roles (View only, Fulfill orders, Manage inventory, Edit form, Manager, Co-owner) + Custom granular permissions incl. separate P&L view/manage (collaborate-transfer-forms) | partial: owner/collaborator, collaborator = full edit + orders | L | P1 | CONFIRMED - per-form Collaborators modal: View only / Fulfill orders (default) / Manage inventory / Edit form / Manager / Co-owner / Custom; Fulfill-orders grant list and the owner-only list shown in full; P&L granted separately via Custom (View P&L / Manage P&L) (§12) |
| Nested builder permissions (Fields/Products/Shipping/Payment settings), mixed save rejected whole (collaborate-transfer-forms, use-ezformz-api) | missing | M | P2 | PARTIAL - owner-only areas enumerated (§12); mixed-save rejection not verified |
| Invite existing account by email, 7-day expiry, optional access expiry + note, accept to activate (collaborate-transfer-forms) | partial: invite-by-email row, pending until signup, no expiry, no invite email sent | S | P1 | CORRECTED - the modal shows invite-by-email with an 'Access expires' datetime and a Note (§12); a separate 7-day invite expiry was not seen |
| Internal Form Discussion thread (collaborate-transfer-forms) | missing | M | P3 | PARTIAL - 'Use form discussion' appears in the Fulfill-orders grant list (§12); the thread UI not verified |
| Transfer form ownership (zero orders only, 7-day invite, resets views/Sheets) (collaborate-transfer-forms) | missing | M | P3 | PARTIAL - Transfer... in the form More actions menu (§2) and 'Form transfer invite' / 'Form transfer decided' events (§9) CONFIRMED; zero-orders and 7-day terms not verified |

Source: https://www.ezformz.net/help/articles/collaborate-transfer-forms

### Integrations

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| Google Sheets live mirror: Orders + Product Summary + Order Items tabs, pre-connection backfill, background updates, Check access / Refresh (sheets-and-airtable) | missing: CSV export only | L | P1 | PARTIAL - connection UI CONFIRMED: URL field, 'Share the sheet with ezformz-sheets@ezformz-integrations.iam.gserviceaccount.com as Editor', 'Rebuilds Orders, Product Summary, and Order Items sheets' (§11); live-mirror/backfill behavior not verified |
| Airtable OAuth sync, structured tables, deleted-record retention (sheets-and-airtable) | missing | L | P3 | PARTIAL - Airtable CONFIRMED: 8 tables with field counts (Orders 25, Order Items 11, Payments 12, Products 10, Product Options 11, Coupons 24, Shipping Options 9, Form Summary 10), Connect / Refresh status, 'Not connected' (§11); deleted-record retention not verified |
| Webhooks / Zapier / Slack / Discord | not documented in articles read; missing in ours | ? | wait | CORRECTED - NO webhooks and NO Zapier exist (§11, GAPS b). Integrations are Airtable, Google Sheets, ChatGPT/Claude MCP, and API keys. Resolves the 'wait' |

Source: https://www.ezformz.net/help/articles/sheets-and-airtable

### Analytics / P&L

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| Form analytics: views, orders, conversion, revenue, top customers, 30/60/90-day charts (analyze-form-orders) | missing: revenue total + counts only; no view tracking | M | P1 | NOT VERIFIED - a Views stat exists on form cards (§2); no analytics page or charts were seen |
| Revenue report: date ranges, status selection, per-form drilldown, CSV (customize-dashboard) | missing | M | P2 | PARTIAL - Sales & Reports nav + widget CONFIRMED (§1); report detail not verified |
| P&L: per-form, paid orders in period, unit costs, shipping/fee/other costs, dated expenses/credits, products tab allocation, Excel + detailed CSV (use-profit-loss-reports) | missing: no cost fields anywhere | L | P1 | CONFIRMED - P&L page: form dropdown, date range, Apply dates, Refresh, Download Excel, Detailed CSV, tabs Orders & costs / Products / Fees & expenses (§10); account-level P&L page (§12). The inline-profit-on-Orders contradiction stays NOT VERIFIED (no orders) |
| Discount usage / repeat customers / AOV / stock watch widgets (customize-dashboard) | missing | M | P2 | PARTIAL - Repeat Customers, Revenue, Inventory Summary, MOQ Progress widgets among the 17 (§1); discount-usage and AOV widgets were not in the named list |

Sources: https://www.ezformz.net/help/articles/analyze-form-orders ,
https://experimental.ezformz.net/help/articles/use-profit-loss-reports ,
https://www.ezformz.net/help/articles/customize-dashboard

### Account / settings / API / AI

EZFormz `FormSettings` (27) [V, OpenAPI]: block_border_style, notify_on_order,
send_confirmation, confirmation_subject, confirmation_body, max_submissions,
max_items_sold, open_date, open_date_tz, close_date, close_date_tz,
thank_you_heading, thank_you_message, thank_you_redirect_url, form_password,
google_sheet_url, google_sheet_columns, auto_sync_new_orders, auto_sync_status,
auto_sync_tracking, sheet_paused, sheet_layout, allow_edit_requests,
edit_requests_additions_only, closed_edit_requests, closed_edit_request_fields,
show_reviews. Plus documented UI settings not in that schema: order limits
(min/max items, subtotal, final total), access modes, notification cadence [V].

OrderForm `FormSettings` (7): moq, currency (unused), seller_email_notify,
success_message, mode, store_layout, cover_step. Mode/store_layout/cover_step
are ours-only (storefront is an OrderForm differentiator EZFormz docs do not
show; do not remove for parity).

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| Open/close dates with timezone, countdown before open (set-form-limits-access) | missing | S | P0 | NOT VERIFIED - open/close dates were not seen in the audited Settings screens (§11) |
| Limits: max submissions, max items sold, min/max items/subtotal/final total per order (set-form-limits-access) | partial: form MOQ total only | S | P0 | NOT VERIFIED - max submissions / items sold / per-order limits were not seen in the audited Settings screens (§11) |
| Access modes: Public / Password / Invite-only approved emails with per-email order limits (set-form-limits-access) | missing: published = public | M | P1 | PARTIAL - a form password is implied (owner-only 'password' item in Collaborators, §12); invite-only mode not verified |
| Thank You Page custom heading/message + Redirect URL replacing thank-you (configure-form-emails) | partial: success_message in-page only, no redirect | S | P0 | NOT VERIFIED - no thank-you heading/message/redirect controls were seen; the confirmation screen copy appears in the email preview (§9) |
| Confirmation email: toggle, header image, Simple vs Full custom layout, 9 template variables, Preview Email (configure-form-emails) | partial: fixed buyer confirmation email, no customization | M | P1 | CONFIRMED - Send confirmation toggle, 'Use form header image' toggle, custom email with the {{payment_instructions}} variable, Preview Email modal with sample data (§9). Only that one variable was seen; '9 variables' and the Simple/Full naming not verified |
| Seller notification cadence Off/Every/Daily/Weekly digest per form (configure-form-emails) | partial: on/off toggle + Telegram ping (ours-only plus) | S | P2 | CONFIRMED - per-form Email Notifications: Off / Every order instant / Daily digest / Weekly digest (§9) |
| Account notification matrix: bell/email/push/Telegram per event, Announcements feed (manage-account-preferences) | missing | L | P3 | CONFIRMED - account matrix of 16 events x In-app / Email / Push / Telegram with defaults (In-app+Email on, Push/Telegram off), Browser Push + Telegram DM channels, Weekly Report (§9) |
| Account: Saved Checkout Info, timezone, default Buying/Selling dashboard, USD locked (manage-account-preferences) | partial: profile + telegram_chat_id; currency stored unused | S | P2 | CONFIRMED - Profile: Saved Checkout Info (full field set), Default dashboard Buyer/Owner; Form Defaults: 'Account currency is locked to USD.'; Timezone America/Chicago (§12) |
| Theme: 13 groups (colors, typography, background, pageBorder, buttons, inputs, sections, productCards, layout, borders, labels, decorative, shipping) (OpenAPI ThemeSettings) | partial: 8 keys, 11 presets, photo bg/banner | M | P2 | CORRECTED - Appearance UI is Quick design / Background / Components / Selected block / Saved designs, with 14 component types gated by 'Customize this component' (§8); NO custom CSS field exists anywhere in Appearance (§8). The 13 OpenAPI groups are schema shape, not UI |
| API keys: named, per-area permissions, 30/90-day expiry, max 5, replace flow, last-use (use-ezformz-api) | partial: bearer keys hashed/shown once/revocable; no permissions/expiry/limit | S | P2 | PARTIAL - API keys live under Account -> AI Builder BETA -> API Keys: 'API keys are used for Claude MCP connector and direct API access. ChatGPT uses OAuth sign-in instead - no key needed.' (§11); named/per-area permissions, expiry, and the max-5 cap not verified |
| API surface: forms/products/shipping/coupons/sales/orders/analytics/themes/images + builder targeted-edit + P&L endpoints, 60 req/min (use-ezformz-api, OpenAPI) | partial: forms/blocks/products/shipping/coupons/promotions/orders/collaborators; no sales/analytics/themes/images/builder/P&L | M | P2 | NOT VERIFIED - only a 'View API Docs' link was seen (§11) |
| AI builder via ChatGPT/Claude OAuth connector, broad create/edit/publish, draft-first (build-with-ai) | missing in-app (API is agent-friendly) | L | P2 | CONFIRMED - 'Build with AI' menu on My Forms (§2); ChatGPT and Claude connect panels, Claude via MCP with 'No API key required. Access is scoped to your account and revoked instantly from Connected Apps.' (§11) |
| Reviews: paid-order 1-5 stars, 30-day window, one per form, show_reviews setting (view-buyer-orders-receipts) | missing | M | P3 | PARTIAL - Public reviews toggle: 'When on, buyers can leave a review after completing their order.' (§12) plus review notification events (§9); the 30-day window and one-per-form rule not verified |

Sources: https://www.ezformz.net/help/articles/set-form-limits-access ,
https://www.ezformz.net/help/articles/configure-form-emails ,
https://www.ezformz.net/help/articles/manage-account-preferences ,
https://www.ezformz.net/help/articles/use-ezformz-api ,
https://www.ezformz.net/help/articles/build-with-ai ,
https://ezformz.net/openapi.json

### Buyer accounts

| EZFormz feature [V] | OrderForm | Gap | Pri | Audit |
|---|---|---|---|---|
| Buying workspace / My Orders: guest orders matched by checkout email on sign-in, order actions (edit request, mark received, add proof/TXID, message seller, review) (view-buyer-orders-receipts) | missing by design ("Buyers never need an account", app/page.tsx:18) | L | P1 | PARTIAL - buyer self-service CONFIRMED via the confirmation email buttons 'Pay & Upload Proof' / 'Edit Your Order' / 'View My Purchases' (§9); guest-order email matching not verified |
| Saved Checkout Info opt-in, Use saved info at checkout (manage-account-preferences) | missing (known gap) | M | P1 | CONFIRMED - Saved Checkout Info on the Profile page (Full Name, Display Name, Username, Country, Street, City, ZIP) (§12) |
| Saved forms bookmark with nickname/pin (view-buyer-orders-receipts) | missing | S | P3 | NOT VERIFIED - no bookmark control was seen |
| Protected immutable receipt snapshot + preserved/current PDF downloads, JSON/CSV documents export (view-buyer-orders-receipts) | missing | M | P2 | PARTIAL - account Export Data JSON CONFIRMED ('Download Export JSON': profile, forms, products, options, orders, shipping, §12); the buyer receipt snapshot / PDF downloads not verified |

Source: https://www.ezformz.net/help/articles/view-buyer-orders-receipts

## Ranked implementation queue (post-audit)

Re-ranked 2026-12-17 after the interactive audit. Each item carries the
behavior spec from the audit (exact copy/states where the audit recorded
them), the OrderForm files/tables/migrations it touches, and a one-line
effort estimate. Items the audit could not verify (order detail workflow,
refunds) keep their help-doc [V] specs and are flagged as such.

### P0 - seller-blocking, spec verified live

1. **Builder live preview.** Spec [A] (audit PREVIEW): Preview opens a
   full-width iframe below a "Preview / Back to Editor" bar and renders the
   SAVED form (unsaved edits are not shown); the honeypot "Website" field is
   present; Submit is disabled with the footer "Preview only - no order can
   be submitted here. Save your changes, then use the public form link to
   place a real order." Interactions are live: quantity changes update the
   summary and raise a blue banner "Prices refreshed. Review your order
   summary."; a coupon apply shows a green chip "AUDIT10 (10% off eligible
   items)" plus "Coupon applied: 10% off eligible items". Touches:
   `components/FormBuilder.tsx` (preview pane/modal), reuse
   `components/PublicOrderForm.tsx` + `components/Storefront.tsx` with a
   preview flag that disables submit. No migration. Effort: M, about 3-5
   days.
2. **Explicit-save semantics + save validation (NO autosave).** Spec [A]
   (audit section 3): orange pill "Unsaved changes" / green "Saved" with
   tooltip "Changes are saved only when you click Save changes."; Save
   changes disabled when clean; "Saving..." state during save; Check/Retry
   Save appears while saving; Undo is disabled until save resolves
   ("Resolve Save before using editor Undo"); save is BLOCKED by inline
   validation alerts (e.g. an unnamed shipping option: "Add a name for this
   shipping choice." under "Review the name and price of each shipping
   choice."). Correction (b) applies: do not build autosave. Touches:
   `components/FormBuilder.tsx`, `components/builder-editors.tsx`, the form
   save API routes (single-commit save + server validation errors). No
   migration. Effort: M, about 3-4 days.
3. **Stock decrement + reservation.** Spec: help-doc [V]; the audit could
   NOT verify EZFormz's live behavior (no orders, audit section 10), but
   the builder side is [A]: variant STOCK with "Leave stock empty for
   unlimited." (audit section 4). Decrement product/variant stock
   atomically at submit (conditional UPDATE ... WHERE stock >= qty),
   release on cancel. Touches: `app/api/submit/route.ts`,
   `app/api/orders/status/route.ts`; migration recommended: a
   `product_variants` table (variant stock currently lives in products
   JSONB, which makes atomic decrement awkward; the table also unblocks
   variant sale/bulk/max-per-order). Effort: M, about 4-5 days.
4. **Order operations pack.** Spec [A] where reachable (audit section 10):
   the 14 statuses (export popover list), "Show payment totals" toggle
   revealing CRYPTO / NON-CRYPTO cards with BREAKDOWN disclosures, export
   popover (scope All orders / Current filter; 14 status checkboxes; "Only
   new orders since last export", "Exclude cancelled orders", "Include
   cancelled orders"), empty state "No orders yet / Orders will appear here
   when customers submit them." Order detail contents, the status-change
   workflow, and refunds are NOT VERIFIED (correction d); their spec stays
   help-doc [V] until an account with orders can be audited. Build:
   14-status enum + status emails, tracking number(s) + tracking email,
   seller_notes, orders search/filter/sort/pagination/bulk-status.
   Touches: `components/SubmissionsTable.tsx`, `lib/types.ts`,
   `lib/notify.ts`, `app/api/orders/**`; migration: `submissions`
   add `tracking_number text`, `seller_notes text`, widen the status
   check. Effort: M, about 1 week.
5. **Form-wide sale + free-shipping threshold.** Spec [A] (audit section 4,
   Sales tab): "Form-wide sale active" toggle; Sale name (e.g. "July 4th
   Sale"); Starts/Ends datetime pickers; "When product/variant promos also
   match" dropdown (options "Keep only the better discount / Stack /
   Replace" were inferred in the audit, not opened - confirm at build
   time); "Allow coupons and advanced offers while this sale applies";
   Subtotal tiers + Add; Quantity tiers + Add; Free shipping threshold
   toggle; Advanced automatic offers + "Manage Automatic Sale Offers".
   Touches: migration (new `sales` table mirroring the sale shape +
   promotion rules JSONB), `lib/pricing.ts` (sale layer between catalog
   promos and coupons - design the pricing-layer order once, here), a
   builder Sales editor in `components/FormBuilder.tsx` /
   `components/builder-editors.tsx`, sales API routes. Effort: L, about
   2 weeks.
6. **Coupon engine v2 (no scheduling).** Spec [A] (audit section 7):
   Simple/Advanced setup toggle; 11 templates (Percentage off entire
   order; Fixed amount off entire order; Percentage off selected products;
   Fixed amount off each selected item; Percentage off highest-priced
   item; Buy X, Get Y; Spend X, receive Y off; Buy more, save more; Gift
   with purchase; Build a bundle; Free or discounted shipping); editor
   fields incl. codes "one per line or separated by commas" (name/code
   "will not be shown to buyers"; "Leave blank to auto-generate"), Min
   eligible items, Min eligible purchase, Shipping discount
   None/%/Fixed/Free, and a live "Review before saving" box ("Try applying
   it to some sample items"); success toast "1 coupon added"; list entry
   shape "Audit 10(AUDIT10) UNSAVED CHANGES - 10% off eligible items
   (unlimited)" with Edit / Pause / Duplicate / Delete; Allow Multiple
   Coupon Codes toggle ("When off, applying a new coupon replaces the
   current one."). Correction (a) applies: NO start/end scheduling exists
   in EZFormz's live editor, so none is built for parity. Build: total +
   per-customer uses, first-order-only, per-order discount cap, total
   budget, campaign label, stacking mode, multiple codes up to 5 behind
   the form toggle. Touches: migration (`coupons` add starts-less limit
   columns: per_customer_limit, first_order_only, max_discount_amount,
   discount_budget + budget_used, campaign_name, stacking_mode;
   `submissions.coupon_codes text[]`, legacy single code kept),
   `lib/pricing.ts`, `app/api/coupon`, submit route, CouponsEditor in
   `components/builder-editors.tsx`. Effort: M, about 1 week.
7. **Payment method completeness + collect later.** Spec [A] (audit
   section 5): method types Venmo / Cash / Cash App / PayPal / Zelle /
   Wise / Zeno / Crypto / Custom; per-method Logo dropdown (Auto-match /
   No logo / Cash ($) / Generic crypto / USDC / USDT / PYUSD / PayPal /
   Solana / Ethereum / Bitcoin / Apple Pay / Venmo / Cash App / Zelle /
   Wise), Optional note ("e.g. 'Use Friends & Family'"), QR via + Upload
   QR or "Use image from URL"; "Limits & payment adjustment": Transaction
   limit ("0 means unlimited."), Payment adjustment None / Surcharge (%) /
   Surcharge ($) / Discount (%) / Discount ($); Published toggle per
   method; "Request payment later" toggle ("Let buyers place orders now
   and request payment later."); account-level Saved Payments with an add
   modal (whose method list lacks Cash - an EZFormz inconsistency, not
   ours to copy). The fee-on-first-payment-only discount rule stays [S]:
   do not ship that nuance until verified. Touches: `lib/types.ts`
   (`PaymentMethod` + fee/usage/logo/qr/hidden), `lib/pricing.ts` (fee in
   the authoritative total), `components/builder-editors.tsx`
   (PaymentMethodsEditor), Settings saved payments (`profiles`). No
   migration (blocks JSONB). Effort: M, about 1 week.
8. **Conditional logic engine.** Spec [A] (audit section 3): every field's
   Properties carries a CONDITIONAL LOGIC panel, "Show when ALL/ANY of
   these are true", + Add condition; operator sets by source type are
   help-doc [V] (the audit did not open them per type). Server rule [V]:
   a required field hidden by a condition is skipped at submit. Touches:
   `lib/types.ts` (`conditions` on Block), condition editor in
   `components/builder-editors.tsx`, show/hide in
   `components/PublicOrderForm.tsx` / `components/Storefront.tsx`,
   required-skip in `app/api/submit/route.ts`. No migration (blocks
   JSONB). Effort: L, about 1.5-2 weeks.

### P1 - high value

9. **Extra field types + shared STYLE panel.** Spec [A] (audit section 3):
   the 22 BASIC + LAYOUT inventory (see Blocks / fields note). Recorded
   behaviors: Price ("Currency Amount") helper "e.g. Reference amount only
   - does not add to the order total or Profit & Loss"; Countdown Timer
   with Target Date/Time and a timezone list (ET/CT/MT/Arizona MST/PT/AKT/
   HST/UTC/London/Paris/Berlin/Tokyo/Sydney), canvas of 4 boxes
   Days/Hours/Minutes/Seconds and the unset text "Set a target date and
   time in the builder."; Rating renders 5 empty stars; File Upload has NO
   type/size settings in the builder; Number has NO min/max. Shared STYLE
   panel: font dropdown in 6 groups (Sans/Serif/Display/Handwriting/
   Monospace lists in audit section 3), Text Size 10-64, Weight
   Default/Bold, Alignment, Letter Spacing (px), Line Height, Font Color,
   Background, Decoration None/Underline/Strikethrough/Italic, Opacity
   slider. Touches: `lib/types.ts` BlockType, renderers in
   `components/PublicOrderForm.tsx` / `components/Storefront.tsx`,
   editors in `components/builder-editors.tsx`; file_upload needs a
   storage bucket + submit validation (migration for the bucket, reusing
   the payment-proofs pattern). Effort: L total, about 2 weeks, shippable
   in tranches.
10. **Variant / product completeness.** Spec [A] (audit section 4):
    variant row = name, price, unlimited (infinity) field, STOCK, LOW
    ALERT, MAX/ORDER ("Maximum quantity..."); footer chips Sale / Bulk /
    Note + Published toggle; variant SALE panel (SALE PRICE, SALE ENDS
    date + time, "Times in America/Chicago", Remove sale); variant BULK
    panel (default tier "Buy 5 = 10% off", "+ Add Tier", "Remove all");
    product editor: Photos 0/8, Volume/Size ("e.g. 30 capsules, 10 ml"),
    Links 0/8, Tags with defaults (Best Seller, New, Popular, Limited);
    Display tab: Product Display Style Individual / Dropdown buy multiple,
    Image Size Small 120 / Medium 200 / Large 320 / Square 1:1 / Original,
    "Buyer Low Stock Display" ("Shows 'X left' when stock is at or below
    this number. Use 0 to hide it."), Quantity Input Style Number Input /
    Dropdown preset. NOT seen in EZFormz: SKU, digital/downloadable,
    per-variant image (GAPS d) - do not build for parity. Touches:
    `products` columns/JSONB (max_per_order, low_stock_threshold, sale
    window, bulk tiers, visibility), `components/builder-editors.tsx`,
    renderers, `lib/pricing.ts`. Effort: M, about 1 week.
11. **Edit Order + seller manual discount.** Spec: help-doc [V] only; the
    audit could NOT verify it (no orders). Buyer-side anchors [A]: the
    "Edit Your Order" email button and the "Edit request submitted /
    Edit request decided" events (audit section 9). Build: seller edits
    items/qty/buyer/address/shipping/notes, server recalc via
    `priceOrder`, seller-applied discount/coupon with limit bypass
    recorded as seller-applied, optional buyer notify. Touches: migration
    (`submissions.adjustments jsonb`, edit history), order detail in
    `components/SubmissionsTable.tsx`, `app/api/orders/**`. Depends on
    P0-4 and the P0-5/6 pricing layers. Effort: L, about 1.5 weeks.
    BUILT 2026-12-17 (seller-side half; the buyer-initiated "Edit Your
    Order" request flow stays with item 12): `lib/order-edit.ts` (pure
    decisions) + `lib/order-edit-server.ts` (executor) +
    `app/api/orders/edit`, editor on the order detail page, seller
    adjustment lines in detail/table/CSV, opt-in buyer email
    (`notifyOrderEdited`). Stock moves through the new
    `replace_order_stock` RPC (one transaction, flag stays set) with a
    tested fallback composing `set_order_stock_state`; coupons
    reconcile through `set_order_coupon_state` (release/re-apply;
    cancelled orders sync released rows only). Migration
    `supabase/migration-2026-12-17-order-edits.sql` written, NOT run;
    read/write paths tolerate the missing columns. Deferred: no v1 API
    edit endpoint in this item. UNVERIFIED choices (docs silent):
    seller discount base = merchandise after engine discounts; form
    MOQ not enforced on edits; seller-applied coupons recorded in
    adjustments only, never in coupon_redemptions/counters.
12. **Buyer self-service (My Purchases).** Spec [A] (correction g; audit
    sections 9 and 12): the confirmation email's default layout "includes
    the order summary, item details, total, and buyer action buttons when
    needed" - "Pay & Upload Proof", "Edit Your Order", "View My
    Purchases"; Saved Checkout Info lives on the buyer Profile (Full Name,
    Display Name, Username, Country, Street, City, ZIP) and pre-fills
    checkout. Build: buyer accounts matched to orders by checkout email,
    add proof/TXID after ordering, edit requests, mark received, saved
    checkout info. Touches: Supabase Auth buyer role, My Orders pages,
    `lib/notify.ts` (button-bearing confirmation email), order-access
    queries by buyer email; migration: buyer profile fields on
    `profiles`. Depends on P0-4 / P1-11 for order actions. Effort: L,
    about 2 weeks.
    BUILT 2026-12-18 as a UNIFIED account (Peyton's decision the same
    day: one login for buyers and sellers, no fragmentation - there is
    NO separate buyer role or buyer area). The dashboard shell carries
    two tabs, My Booths (the existing forms dashboard, renamed) and My
    Purchases, and the Booths home opens with a purchases strip; seller
    functionality is untouched. Claiming: `submissions.user_id` stamps
    the account on a signed-in checkout (submit route resolves the
    session; the column joins the existing strip-and-retry insert, so
    pre-migration orders still place, unstamped), and a purchase ALSO
    belongs to the account whose verified account email matches the
    order's buyer contact - trimmed, case-insensitive, email-shaped
    contacts only: phone/username contacts never auto-claim (the rule
    lives once, in `lib/purchases.ts`, re-verified server-side on every
    row; reads are service-role-mediated in `lib/purchases-server.ts`
    with NO new RLS policies, and an unclaimed id 404s like a missing
    one). My Purchases lists across all sellers (booth, seller, order
    number, date, items, total, buyer-friendly status label, tracking);
    the detail page shows items, totals breakdown, address, payment
    method + the shared `paymentStanding`, tracking, and the edit
    history (seller notes never render). Pay & Upload Proof: on
    `payment_due` orders the buyer attaches a proof (the existing
    /api/upload-proof path; the path must carry this form's slug
    prefix) and/or a TXID validated by the same
    `lib/payment-verification.ts` as submit (the seller's own address
    is rejected as a TXID), writes the order's payment fields so every
    standing surface agrees, and emails the seller
    (`notifyPaymentAttached`). Edit Your Order: while the order is
    still Received (`new`) the buyer edits quantities/removals (never
    additions - the route filters lines to ones already on the order),
    buyer fields, address, and shipping through the P1-11 executor
    itself: `applyOrderEdit` gained an actor kind, buyer saves record
    `actor_kind: "buyer"` in the history and ALWAYS email the seller
    (`notifyBuyerEdit`), seller adjustments on the order are preserved
    verbatim by re-supplying the recorded adjustments, and seller notes
    are outside the buyer's reach; past Received the detail is
    read-only. This is a DIRECT edit, not EZFormz's request/approve
    flow - Peyton's brief specified direct editing with seller
    notification. Confirmation email: plain-text links (the email is
    text-only) - View My Purchases always, Pay & Upload Proof only
    when `payment_due`, Edit Your Order to the detail page; Fix 2's
    standing copy is untouched. The links land on the dashboard, whose
    layout now redirects signed-out visitors to /login?next=<path>
    (path stamped by the new root `proxy.ts`, Next 16's middleware
    rename; the login/signup pages validate `next` through
    `safeNextPath`, same-site paths only) and return the buyer to the
    purchase; a guest who signs up with the order's email finds it
    claimed. Saved Checkout Info: `profiles.saved_buyer_info` jsonb
    {full_name, email, phone, address{name, line1, line2, city, state,
    postal, country}} (a column, not a table - the P0-7
    saved_payment_methods pattern), edited in a "Saved information"
    section of the unified Settings; EZFormz's Display Name / Username
    / platform fields are NOT stored (our checkout's username is a
    per-form field with per-form labels, and the Name & Email extras
    item owns the visibility toggles). Both renderers prefill from it
    via `lib/saved-info.ts` `checkoutPrefill` (contact precedence:
    saved email, then saved phone, then the account email as the saved
    email's default; the address returns as a copy, and a resumed
    local draft still replaces it); checkout edits never write back -
    the profile is written only in Settings and by the submit route's
    fill-if-empty stamp (a signed-in checkout saves what was entered
    ONLY when the saved record is completely empty). Migration
    `supabase/migration-2026-12-18-buyer-accounts.sql` (user_id + the
    two claim indexes + saved_buyer_info; schema.sql synced) written,
    NOT run - every surface degrades pre-migration (email-claim-only
    purchases, unstamped orders, the Settings save reports the missing
    column). NOT built from the spec line: mark received, message
    seller, and reviews (the parity-table rows keep their own homes).
    Tests: 23/23 compiled-lib checks (claim rule incl. phone/handle
    non-claims, edit gate, pay-attach reuse incl. own-address
    rejection, prefill mapping + precedence + copy isolation,
    safeNextPath); tsc clean; webpack build clean (the route table
    shows /dashboard/purchases and the Proxy). Demo seed: order #Z949NP
    placed through the real /api/submit (notifications disabled) on the
    E2E Test Form with buyer = the test account's own email, so one
    login shows it in My Purchases by the email claim and the account's
    booths in My Booths; guest hits on both purchases routes verified
    to 307 to /login?next=<that page> on a local production server.
    UNVERIFIED: the signed-in purchases pages themselves were not
    rendered with a real login (the test account's password is not
    recoverable), and nothing was exercised against the migrated
    schema - both wait for Gary's ship pass (push, migration, live
    smoke).
13. **Confirmation email customization.** Spec [A] (audit section 9):
    Send confirmation toggle; "Use form header image" toggle; "Default
    email includes the order summary, item details, total, and buyer
    action buttons when needed."; custom email toggle revealing a custom
    message + the {{payment_instructions}} variable, with notes "Standard
    mode appends the order summary after your custom message." and
    "Normal order confirmations do not repeat payment instructions unless
    you add {{payment_instructions}}."; Preview Email button opening a
    modal preview with SAMPLE data (not the form's real data). Touches:
    `FormSettings` JSONB (subject/body/layout), `lib/notify.ts`, builder
    Settings UI. No migration. Effort: M, about 3-4 days.
14. **Shipping add-ons + quote-after-order.** Spec [A] (audit section 4,
    Shipping tab): option row = image or image URL, name, price, Type
    Standard/Add-on, Auto-select toggle, Quote after order toggle;
    "Require Shipping Method" toggle; section title editable ("Shipping").
    Touches: migration (`shipping_options` add `option_type`,
    `auto_select`, `quote_after_order`), `lib/pricing.ts` (add-ons stack
    above Total), editors, public renderers; the quote amount lands in
    Edit Order (P1-11). Effort: M, about 4-5 days.
15. **Form settings expansion.** Spec: help-doc [V] only - the audit did
    NOT see open/close dates, submission/item limits, access modes, or
    thank-you/redirect controls in the Settings screens it opened
    (correction-adjacent gap; a settings-focused audit pass with a
    populated account is the way to close it). Build per [V]: open_date /
    close_date (+tz) with countdown, max_submissions, max_items_sold,
    min/max items/subtotal/final total, password + invite-only access,
    thank_you_heading/message/redirect_url. Touches: `FormSettings` JSONB
    (no migration), enforcement in `app/api/submit/route.ts` + public
    page states, `components/FormBuilder.tsx` Settings. Effort: M, about
    1 week.
16. **Dashboard stats, analytics basics, P&L.** Spec [A] (audit sections
    1, 2, 10): six stat cards (Today's revenue, Orders today, Pending
    orders, All-time revenue, All-time orders, Customers) with footnote
    "Revenue is submitted order totals excluding cancelled orders, not
    confirmed payments. Today uses America/Chicago."; form-card STATS
    SHOWN picker (9 stats: Views, Orders, Revenue, Conversion, Avg order,
    Last order, Repeat buyers, Total orders, Received); P&L page with
    form dropdown, date range, Apply dates, Refresh, Download Excel,
    Detailed CSV, tabs Orders & costs / Products / Fees & expenses.
    Touches: migration (`form_views` or a daily view rollup; `pnl_costs`,
    `pnl_expenses`), dashboard pages, analytics/P&L API routes. Effort:
    L, about 2 weeks.
17. **Granular collaborator roles.** Spec [A] (audit section 12):
    per-form Collaborators modal - invite by email; roles View only /
    Fulfill orders (default) / Manage inventory / Edit form / Manager /
    Co-owner / Custom; Access expires datetime; Note; Send Invite.
    Fulfill orders grants: View orders, Manage order status/details,
    Message buyers, Export order data, Use form discussion. Owner-only,
    never shared: publish/close, delete, duplicate/copy, transfer, URL
    slug, password, payment instructions, Google Sheets
    connection/sync, collaborator management. P&L is separate: Custom
    grants View P&L / Manage P&L. Touches: migration
    (`form_collaborators` add role, permissions JSONB, access_expires_at,
    note), RLS/API enforcement, Collaborators UI, invite email via
    `lib/notify.ts`. Effort: L, about 1.5 weeks.
18. **Google Sheets mirror.** Spec [A] (audit section 11): a URL field;
    setup copy "Share the sheet with <service account> as Editor" (ours
    uses our own service-account address); "Rebuilds Orders, Product
    Summary, and Order Items sheets". Build the same three-tab rebuild +
    background updates on order/status/tracking change. Touches: new
    `lib/sheets.ts`, form settings JSONB, sync triggers in order routes.
    No schema migration beyond settings. Effort: L, about 1.5 weeks.
19. **Account-level shipping + sales tax integrations.** Spec [A]
    (correction f; audit sections 6 and 12): Shipping Integration page -
    EasyPost (USPS/UPS/FedEx/DHL) or Shippo, API key field with
    Show/Verify, "Your API keys are stored securely (AES-256-GCM
    encrypted).", From Address, Package Presets (+ Add Preset). Sales
    Tax page - TaxJar / TaxCloud, API token with Show/Verify, send order
    "when it's" Paid and confirmed (recommended) / As soon as placed /
    When shipped / Completed; cancelled/refunded orders automatically
    reversed. Touches: migration (account integration settings with
    encrypted credentials, package presets), Shippo via the existing
    workspace connector pattern (app needs per-seller keys), tax calls
    from `app/api/orders/status/route.ts`. Depends on P0-4 tracking.
    Effort: L, about 2 weeks.

### P2 - nice to have / later

20. **Builder depth: canvas, drag, undo, templates, backup, bulk tools.**
    Spec [A] (audit sections 3, 4, 11): block toolbar (Move to top, up,
    down, Copy, delete) with drag handles - note the audit's drag attempt
    did NOT reorder while the buttons worked, so build button-first
    reorder and treat drag as polish with a visible drop indicator;
    delete is instant with NO confirm and NO toast; Undo restores with a
    light-blue "Undone" toast; palette click appends a field at the end
    of Page 1, selects it (blue dashed outline), and opens its Properties
    slide-over (with a widen control); a dashed "+ Merge into card above"
    divider sits between blocks; Settings -> Tools: Save as Template /
    Load Template / Download Backup / Load backup into editor / Legacy
    save exports; Publish tab: Published versions + "Discard my
    unpublished changes"; product bulk tools: Paste List / Import CSV /
    Download CSV template. Touches: `components/FormBuilder.tsx`,
    `components/builder-editors.tsx`, backup JSON export/import routes,
    an undo history store in the builder. No migration (backup is a file
    format). Effort: L total, about 2-3 weeks, separable into M items.
21. **Appearance depth.** Spec [A] (audit section 8): Quick design -
    Starting style Clean / Soft / Bold + "More starting styles"; Layout:
    Form Width Narrow 640 / Medium 800 / Standard 960 / Wide 1100 / Full;
    Section Spacing Compact / Normal / Relaxed / Spacious; Product
    Columns on Phone 1 / 2; Brand colors (Page bg, Form surface, Brand,
    Text) + Auto contrast + Form Transparency slider; Typography (Font
    Family, Header Font Flair with the 10 flair options, Body Font Size
    Default / Small 87.5% / Medium 112.5% / Large 125% / Extra Large
    150%); Background in 3 layers (Base color; Pattern/gradient: None,
    Custom preset, Soft spotlight, Warm gradient, Subtle dots, Diagonal
    lines; Background image with fit Fill / Fit whole / Original / Tile)
    + Page Border/Frame (desktop only) + Header Image Size; Components:
    14 component types, controls disabled until "Customize this
    component" is checked; Saved designs with the note "Uploaded
    background and header images remain attached to the form and are not
    copied into a saved design."; live preview with Desktop/Phone toggle;
    changing a brand color restyles the preview instantly, and Reset is
    itself a dirty (unsaved) change. NO custom CSS exists in EZFormz -
    do not build one for parity. Touches: `lib/themes.ts` (theme JSONB
    expansion), builder Appearance UI. No migration. Effort: L, about 2
    weeks.
22. **Notification matrix + digests.** Spec [A] (audit section 9):
    per-form Email Notifications Off / Every order instant / Daily digest
    / Weekly digest; account matrix of 16 events x In-app / Email / Push /
    Telegram (defaults In-app+Email on, Push/Telegram off; "Price
    reduction review" and "Platform announcements" are in-app only);
    channels Browser Push and Telegram DM (Connect / Refresh; the audit
    saw a "Telegram bot replaced - reconnect your account" banner);
    Weekly Report email toggle. Touches: migration (notification
    preferences on `profiles`), `lib/notify.ts` + digest scheduling.
    Effort: M, about 1 week.
23. **API key hardening + AI builder connector.** Spec [A] (audit
    sections 2, 11): API Keys tab under Account -> AI Builder BETA -
    "API keys are used for Claude MCP connector and direct API access.
    ChatGPT uses OAuth sign-in instead - no key needed."; ChatGPT panel
    "Let ChatGPT build, update, and manage your forms" with Connect +
    a ready-to-paste prompt; Claude via "Claude Desktop (MCP connector)"
    / "Claude Code (MCP)", "No API key required. Access is scoped to your
    account and revoked instantly from Connected Apps."; Connected Apps
    list with Revoke. Build: named keys with per-area permissions and
    expiry on our existing hashed keys, then the MCP surface over the
    REST v1 API. Touches: migration (`api_keys` add name, permissions,
    expires_at, last_used_at), `lib/api-auth.ts`, a new MCP server entry.
    Effort: L, about 2 weeks.
24. **Reviews.** Spec [A] (audit section 12): account Reviews page with a
    Public reviews toggle - "When on, buyers can leave a review after
    completing their order."; notification events "New review received"
    and "Reply to your review" (audit section 9); the form-level
    show_reviews setting is [V]. Build: 1-5 star review on a completed
    order, seller reply, form display toggle. Touches: migration (new
    `reviews` table), public form display, account settings UI. Effort:
    M, about 4-5 days.
25. **Defer.** Airtable sync (audit section 11: 8 structured tables -
    build only if Sheets lands and demand exists); order bundles
    (EZFormz has them only as a coupon template, audit section 7 - no
    pack/ship UI to match); form discussion UI (only a permission grant
    was seen, audit section 12); ownership transfer (menu item + events
    seen, terms unverified); shared inventory across forms; Pirate Ship
    CSV (not seen in the audit at all). Revisit only on seller demand.

### Interactive audit: what it resolved, what is still open

Resolved by the audit (no longer waiting):
- NO autosave in the EZFormz builder (audit section 3) - our explicit
  save already matches; P0-2 covers the pill/validation states.
- Coupon scheduling does not exist in the live editor (audit section 7,
  GAPS i) - removed from the coupon scope.
- Field validation beyond required: tested EZFormz fields have no
  min/max/length/regex (audit section 3) - parity does not require it.
- Webhooks / Zapier: do not exist (audit section 11, GAPS b) - nothing
  to build; integrations are Airtable, Google Sheets, MCP, API keys.
- Tax scope: account-level TaxJar/TaxCloud with defined triggers (audit
  section 12) - queued as P1-19.
- Payment transaction limit and adjustment controls: [S] upgraded to [A]
  (audit section 5). Collect-later toggle confirmed; its payment-link
  page mechanics (30-min / 7-day, bulk) remain [S].
- Theme editor depth: the UI shape is now known (audit section 8) and
  custom CSS is confirmed absent.

Still open (needs an account with orders, or a settings-focused pass):
- Order detail contents, the status-change workflow, refunds /
  cancellations, packing slips, order search (audit section 10, GAPS a).
  Everything in P0-4 / P1-11 beyond the export popover is help-doc [V].
- Inline P&L profit on Orders: the www vs experimental contradiction is
  unsettled; the audit saw the P&L page only with zero orders.
- Form Settings screens the audit did not open: open/close dates,
  submission/item limits, access modes, thank-you/redirect (P1-15 stays
  [V]-spec).
- Builder feel beyond the recorded tests: drag reorder failed in the
  audit's own attempt (buttons worked); merge/group title behavior,
  Page/Section settings, and per-type conditional-logic operators were
  not opened.
- Sessions page content (loading spinner only, audit section 12);
  "+ Add a tab" produced no visible panel (GAPS g); product-level
  Product Sale / Product Bulk chips did not reveal fields (GAPS h).

## Articles read in full

Interactive audit: `EZFORMZ-BACKEND-AUDIT-2026-12-17.md` (signed-in,
read-only, 2026-12-17; sections 1-12, PREVIEW, GAPS / NOT REACHED) - the
[A] source cited throughout.

Builder/fields/logic: edit-form-blocks, sections-and-fields, conditional-logic,
configure-form-emails, sheets-and-airtable, manage-account-preferences,
analyze-form-orders, view-buyer-orders-receipts, reuse-backup-restore-forms,
save-recover-form-work, use-ezformz-api, build-with-ai (all
https://www.ezformz.net/help/articles/<slug>).

Commerce: products-and-variants, bulk-manage-products,
pricing-discounts-coupons, create-coupon-codes (experimental.ezformz.net);
run-sales-promotions, shipping-options, easypost-shippo-labels,
manage-orders-and-bundles, order-statuses, collaborate-transfer-forms,
customize-dashboard, set-form-limits-access (www.ezformz.net);
use-profit-loss-reports (experimental.ezformz.net).

API: https://ezformz.net/openapi.json (full), https://ezformz.net/api-docs
(partial fetch).

Unread: payment-instructions (www), request-payment-balances (experimental).
