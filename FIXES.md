# OrderForm fix list

Bugs found in live use, verified before listing. Each entry: what breaks,
the evidence, the scope, and the fix spec. Implement in order; check off
with the commit that fixes it.

## 1. TXID field accepts the seller's own payment address (found 2026-12-17)

- **Symptom (Peyton's screenshot, Delta Provisions Co., order #BWZ9GJ, placed
  2026-12-17 5:26 PM CT):** the confirmation panel reads "Include your
  Transaction hash / TXID (0x1234567890AbcdEF1234567890aBcdef12345678) with
  your payment so the seller can match it to this order." The value in
  parentheses is the seller's USDC destination address, not a transaction
  hash.
- **Evidence:** the order's stored `payment_verification` is exactly the
  demo method address (42 chars). The buyer pasted the address from the
  panel's own copyable address box into the TXID field and the order went
  through with no complaint.
- **Root cause:** no format validation anywhere. The verification input
  (`components/form-ui.tsx`, shared by both buyer renderers) accepts any
  string; `app/api/submit/route.ts` only trims it. The confirmation panel
  (`PaymentMethodSummary` in `components/form-ui.tsx`) then echoes the
  submitted value inside an instruction sentence.
- **Scope (verified across payment options 2026-12-17):** the unvalidated
  field and the echo exist for EVERY method with a `verification_label`,
  because both renderers (group-buy `PublicOrderForm`, storefront
  `CheckoutForm`) share the one component. The address-as-TXID failure
  applies to every hash-mode method resolved by `methodConfirmation()`:
  USDC / USDT / BTC / ETH / SOL / LTC / XRP / DOGE / BNB / TRX and any
  method with a network set. Screenshot-mode methods (Cash App, Venmo,
  Zelle, PayPal, Apple Pay, Cash) take a free-text handle instead, so the
  format check differs there, but they share the same post-order echo
  sentence.
- **Fix spec:**
  1. Hash mode: validate the TXID client-side and again in
     `app/api/submit` (server is authoritative). Format per network:
     64 hex chars for EVM chains and Bitcoin; base58, 64-88 chars for
     Solana; a documented fallback pattern for the other crypto labels.
  2. Hard-reject a verification value equal to the method's own payment
     address, with the error "That is the payment address, not your
     transaction hash."
  3. Confirmation panel: stop embedding the submitted value in an
     instruction. If it is shown at all, label it as a record ("TXID you
     submitted: ..."), never as something to include with the payment.
- **Status:** FIXED 2026-12-17 in commit `da6fe3e`. Shared validator in
  `lib/payment-verification.ts` (64 hex for EVM/Bitcoin and the other
  hex chains with the "0x" prefix accepted and stripped on store,
  base58 64-88 for Solana, documented 32-128 alphanumeric fallback for
  other crypto labels), called by both buyer renderers and
  authoritatively in `app/api/submit`; an exact (case-insensitive,
  prefix-stripped) match with the method's own address returns "That is
  the payment address, not your transaction hash." The confirmation
  panel half of item 3 shipped with fix 2 in commit `067caf7` (see
  below). Verified by a 51-check test matrix (validation formats,
  address rejection, email and panel branches).

## 2. Confirmation email asks for payment that was already submitted (found 2026-12-17)

- **Symptom (Peyton's screenshot, buyer confirmation email for order
  #S6DFUR):** the email reprints the full payment panel ("Pay with USDC
  (ETH)... Address:... Amount to pay: $9.00, Transaction hash / TXID:
  0x...") and closes "Send your payment using the details above, and keep
  your order number handy." It also labels the total "Total due."
- **Why it is wrong (Peyton's rule):** an order cannot be submitted until
  the payment verification is provided: the TXID for crypto (hash mode),
  the payment screenshot image for Venmo / Cash App / Zelle / PayPal
  (screenshot mode). By the time the confirmation email exists, payment
  has already been made and its proof is on the order. There is never a
  reason to follow up requesting payment for a verified-at-submit order.
- **Evidence in code:** `lib/notify.ts` `paymentLines()` prints the
  "Pay with / Address / Amount to pay" instruction block whenever the
  order is not `payment_due`, even when `payment_verification` or
  `payment_proof_url` is already on the submission; the buyer email's
  closing line (same file) is "Send your payment using the details
  above..." whenever a payment method exists and the order is not
  pay-later. Submit enforces the other direction:
  `app/api/submit/route.ts` rejects a hash-mode order with no TXID and a
  screenshot-mode order with no `payment_proof_url`, unless
  request-payment-later is on.
- **Scope:** every method whose confirmation mode collects verification
  at submit: all hash-mode crypto (USDC / USDT / BTC / ETH / SOL / LTC /
  XRP / DOGE / BNB / TRX, any network method) and all screenshot-mode
  methods (Venmo, Cash App, Zelle, PayPal, Apple Pay, Cash with proof).
  The seller notification is NOT affected: it lists the verification as a
  record, which is correct. The on-screen confirmation panel has the
  same framing problem (see fix 1, item 3).
- **Fix spec:**
  1. In the buyer confirmation email, branch on what was collected:
     when `payment_verification` or `payment_proof_url` is present,
     replace the instruction block and closing line with an
     acknowledgment: payment submitted with the order, the hash on
     record (or "your payment screenshot is attached to your order"),
     seller will confirm. No "Send your payment", no "Total due"
     (use "Total").
  2. The pay-later branch (`payment_due`) stays the only copy that
     treats payment as still to come.
  3. Apply the same acknowledgment framing to the on-screen
     confirmation panel (`PaymentMethodSummary`) so the two surfaces
     agree.
- **Status:** FIXED 2026-12-17 in commit `067caf7`. Buyer email
  (`lib/notify.ts`): when `payment_verification` or
  `payment_proof_url` is present, the instruction block becomes an
  acknowledgment ("Transaction hash / TXID on record: ..." or "Your
  payment screenshot is attached to your order."), the total reads
  "Total:" instead of "Total due:", and the closing is the seller
  confirming shortly; the `payment_due` branch is unchanged, and a
  method that collected nothing at submit keeps the payable-from copy.
  The on-screen panel (`PaymentMethodSummary`) mirrors the same
  framing ("Paid with", value shown only as "you submitted", seller
  confirming shortly); pay-later and nothing-collected layouts are
  unchanged. Seller notification untouched, as specified.

## 3. Date/time inputs overflow their card (found 2026-12-18)

- **Symptom (Peyton's screenshot, Delta Provisions Co. extras page):**
  the "Preferred delivery date" and "Preferred delivery time" inputs
  render wider than their card: the input box extends past the card's
  right edge and is clipped, most visibly at phone widths.
- **Root cause:** native date/time inputs carry an intrinsic minimum
  width. The shared `inputCls` in both buyer renderers set `w-full`
  but no `min-w-0`, so the input's automatic minimum size won over the
  100% width and the box overflowed its container.
- **Scope:** every native input sharing `inputCls` in the field
  renderers (date, time, text, number, email, tel, plus select and
  textarea) in both `PublicOrderForm` and `CheckoutForm`; the builder
  preview renders through the same components and inherits it. The
  file input is a hidden element inside `ProofUpload` and cannot
  overflow; the coupon text input in the group-buy renderer had the
  same missing `min-w-0` in its own class and is fixed alongside.
- **Fix spec:** add `min-w-0 box-border` to `inputCls` (both theme
  variants, both renderers) so inputs fit their container at narrow
  widths, without changing the Manifest card look.
- **Status:** FIXED 2026-12-18 in commit `ecffa8b`. Verified by SSR
  render of the group-buy renderer (manifest and plain themes): the
  date, time, text, number, email and tel field inputs all carry
  `w-full min-w-0 box-border`. Visual confirmation at mobile width on
  the live deploy is still owed.

## 4. Product tag badges break mid-pill (found 2026-12-18)

- **Symptom (Peyton's screenshot, Delta Provisions Co.):** the "Best
  Seller" badge beside the River Roast Coffee Beans title wraps
  INSIDE the pill, "Best" on one line and "Seller" on the next, and
  the pill is clipped at the card's right edge.
- **Root cause:** `ProductTagBadges` rendered each tag as a plain
  inline `<span>` inside the product heading. Inline boxes may
  line-break between words, so a badge that did not fit split
  mid-pill instead of moving to the next line whole.
- **Scope:** everywhere product tags render (the shared
  `ProductTagBadges` in `components/form-ui.tsx`: group-buy card,
  storefront grid and stacked cards, storefront detail modal). The
  product label pill beside the title in the same four headings has
  the identical class pattern and defect, and is fixed alongside.
- **Fix spec:** each pill becomes `inline-block whitespace-nowrap`,
  an atomic box: unbreakable, and the badge group wraps as whole
  pills onto the next line when the title row runs out of room, at
  mobile and desktop widths.
- **Status:** FIXED 2026-12-18 in commit `fb830b3`. Verified by SSR
  render of `ProductTagBadges`: both pills carry `inline-block` and
  `whitespace-nowrap`. Visual confirmation at mobile width on the
  live deploy is still owed.

## 5. Duplicate validation messages on page advance (found 2026-12-18)

- **Symptom (Peyton's screenshot, Delta Provisions Co.):** tapping
  Next with an empty cart shows TWO messages for the same failure at
  once: the inline red text "Add at least one product to your order."
  above, and a red banner inside the pagination bar reading "Please
  complete: Products."
- **Root cause:** `showErrors()` in `PublicOrderForm` (and the inline
  copy in `CheckoutForm`'s submit handler) set BOTH the per-field
  inline error map and a summary banner for every failure set. With
  exactly one error, the banner merely restated the inline message in
  other words.
- **Scope:** page advance (`goNextPage`) and submit in the group-buy
  renderer, and submit in the storefront checkout; both share the
  presentation decision now. Server/submit failures are unaffected:
  they still set the banner directly, alone.
- **Fix spec:** one message per failure, in one place. New shared
  `lib/field-errors.ts`: every error renders inline at its own
  field/block (every key `validate()` produces has an inline home in
  both renderers), and the bar banner becomes a roll-up that appears
  only for 2+ errors, where the count is information the inline
  messages do not carry. Behavior is unchanged: products are still
  required to advance, and the inline wording stays specific ("Add
  at least one product to your order.").
- **Status:** FIXED 2026-12-18 in commit `250515f`. Verified by a
  22-check matrix: the lib's banner/map selection for 0, 1, 2 and 3
  errors (single error yields no banner and exactly its inline
  message; the banner never repeats a single message verbatim), plus
  the SSR checks for fixes 3 and 4 above.
