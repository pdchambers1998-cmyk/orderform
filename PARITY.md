# Reference parity build (Dec 17, 2026)

Built from a live click-through audit of the reference product's PTX order form. Everything
new is opt-in per form/product: forms and products that do not use the new
fields render exactly as before. Local commits only; nothing pushed or
deployed. One migration file was written but NOT run:
`supabase/migration-2026-12-17-parity.sql` (idempotent, includes the GRANT
block). Until it runs on a project, the new submission columns do not exist
there and order submission will fail; run it before deploying this code.

## P1: core commerce parity

1. **Structured payment methods: built.** Methods live on the
   `payment_instructions` block (`block.methods`: id, label, network,
   address, instructions, verification_label, verification_help), so no form
   schema change was needed. Builder: PaymentMethodsEditor (add/remove,
   per-method fields). Public form + storefront checkout: radios; the
   selected method shows a panel with network badge, address in a mono code
   box with a working Copy button (clipboard API + fallback, "Copied ✓"),
   instructions, live "Amount to pay $X" from the current total, and the
   method's verification field (required when the method defines a label).
   Server validates the method id and verification value. The chosen method
   label + verification are stored on the submission (`payment_method`,
   `payment_verification` columns) and shown in the dashboard list, the
   order detail page, and CSV export. Forms without methods keep the old
   free-text behavior untouched.
2. **Multi-variant lines: built.** In the group-buy renderer each chosen
   variant becomes its own line (name, variant, qty stepper, line total,
   Remove). The select reads "Choose an option" before any pick and "Add
   Another Option" after; already-chosen variants are disabled in the
   dropdown. Payload shape unchanged (per-variant items into the existing
   pricing engine). Storefront modal behavior unchanged, per the brief.
3. **Customer info parity: built.** First name + Last name (both required)
   and a required Username field with a fixed "@" prefix; the label is
   configurable per block (`username_label`, default "Username (Telegram /
   Discord / WhatsApp)"). Stored as `buyer_first_name`, `buyer_last_name`,
   `buyer_username` columns; `buyer_name` still stores the combined name.
   Server enforces the split fields whenever a client sends them.
4. **Address parity: built.** State is a dropdown with the 50 states + DC +
   AS, GU, MP, PR, VI, AA, AE, AP; placeholder "Select state". Applies to
   both public renderers.
5. **Consent blocks: built.** New block type `confirmation` (short label +
   rich text, always required, non-singleton). Submit is blocked client-side
   and server-side until checked; the error reads "Please confirm: <short
   label>". Checked confirmations also appear in the dashboard answers.
6. **Instructions block: built.** New block type `text_panel` (optional
   heading + read-only styled panel text, non-singleton).
7. **Collapsible products: built.** Products block header reads
   "Products — N items" with a collapse toggle; collapsing hides the grid
   and preserves selections. Default expanded.
8. **Draft autosave: built (group-buy forms).** The in-progress order
   (items, shipping, coupon, payment method + verification, field values,
   address, notes) persists to localStorage under
   `orderform-draft:<slug>`. On load, a non-empty draft shows the banner
   "A checkout draft is saved on this device. Resume it only if it is
   yours." with Resume and Discard. Cleared on successful submit.
   Storefront cart persistence untouched.
9. **Validation UX: built.** Failed submits mark each invalid field inline
   (red border + message under the field, reference-style wording such as
   "First name is required."), show the red summary banner "Please complete:
   <first field> and N more required fields." above the submit button, and
   auto-scroll to the first error. Applies to both public renderers.

## P2: visual parity

10. **Product images: built.** `products.image_urls` JSONB array (migration
    backfills it from `image_url`); `image_url` stays the cover and is kept
    in sync on save. Builder manages multiple images (URL rows + upload,
    first = cover). Public form and storefront cards/details use a gallery:
    cover by default, prev/next arrows + dot indicators with 2+ images,
    click opens a lightbox (× Close, Escape closes, form state untouched).
    API v1 product create/update paths pass `image_urls` through.
11. **Per-product subtotal + selected state: built.** Cards in both
    renderers show the product's current subtotal when > 0, plus an accent
    outline and a "✓ In your order" / "✓ In cart" marker when it has items.
12. **Floating scroll buttons: built.** Circular buttons bottom-right on the
    public form (both renderers): "Scroll to bottom" (↓) near the top,
    "Back to top" (↑) after scrolling, both mid-page; smooth scrolling.
13. **Cover step: built.** Per-form `settings.cover_step`. When on, the
    group-buy form opens on a cover screen (header image, title,
    description, "Next →") with a "Step 1 of 2" progress bar; the order form
    is "Step 2 of 2" with a "← Back" button beside Submit. The form_header
    block is not repeated in step 2. Default off = unchanged rendering.
14. **Theme background image: built.** `theme.background.kind` gains
    `"image"`: the value is treated as a full-bleed cover background behind
    the form card. Builder shows a URL field when kind=image.

## Addendum: payment confirmations

15. **Order numbers: built.** Every submission gets a 6-character code from
    an unambiguous alphabet (no 0/O/1/I), stored in `submissions.order_number`
    with a unique index on (form_id, order_number); the submit route retries
    up to 5 times on a unique-violation. Shown as #XXXXXX in the dashboard
    list, order detail, buyer emails, and CSV export.
16. **Confirmation screen: built.** After submit, both renderers show the
    order number, the item summary with line totals and the order total,
    the seller's success_message when set, and, when a structured method was
    chosen, the payment panel again (label, network, copyable address box,
    amount to pay, and the verification the buyer provided).
17. **Buyer confirmation email: built.** The Resend buyer email now includes
    the order number (also in the subject) and, when a structured method was
    chosen, the method label/network, address, and amount to pay, so the
    email is payable-from. Seller email/Telegram text also carries the order
    number, username, and payment method/verification.
18. **Status-change emails: built.** Dashboard status changes now go through
    `POST /api/orders/status` (session auth, RLS-scoped update) instead of a
    direct client update; on `paid` or `shipped` it sends the buyer
    "Payment confirmed for order #…" / "Your order #… has shipped" with the
    order number and form title via the existing notify path. No-ops safely
    when email is unconfigured or the buyer contact is not an email address.

## Verification

- `npm run build` passes clean (TypeScript + production build).
- Smoke test: a temporary fixture route rendered the public form with every
  feature on (cover step, image background, methods, multi-variant product,
  3-image product, confirmation + text_panel blocks) behind a local
  production server; the fixture was deleted before the final commit.
  Confirmed in the served HTML: cover screen with Next button and Step 1 of
  2 progress, image background URL, payment radios (Cash App, USDC +
  Ethereum), the payment panel with the $cashtag code box, Copy button and
  "Amount to pay $128.00", the variant select ("Choose an option", Full Kit,
  Half Kit), confirmation text + label, "Select state" with the full state
  list incl. territories and AA/AE/AP, First/Last name and the default
  Username label, the instructions panel, "Products — 2 items", and gallery
  prev/next arrows.
- Client-only interactions (copy-to-clipboard action, adding a second
  variant line, the draft banner appearing on reload, lightbox open) were
  verified by code review, not by a browser click-through: they run on the
  unchanged pricing engine and the same line-building pattern the storefront
  already used, and the server independently enforces the confirmation,
  payment-method, and split-name rules.
