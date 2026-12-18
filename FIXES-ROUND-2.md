# Fixes Round 2 (2026-12-18)

From two live QA passes (buyer + seller, signed in as the test
account). One commit per fix, in order F1-F10. No migrations were
needed; nothing here changes lib/pricing.ts math. Verified with
`npx tsc --noEmit` (clean), `npm run build` (passes), the existing
`node --test lib/pointer-drag.test.mjs` (4/4), and the new
`node --test lib/fixes-round-2.test.mjs` (8/8).

## F1 CRITICAL - Buyer purchases never received line items

**Root cause:** `public.submission_items` has no `created_at` column
(see supabase/schema.sql), but two buyer-path queries ordered by it:
`attachItems()` in lib/purchases-server.ts (feeds the My Purchases
list, the purchase detail, and - via `loadClaimedPurchase` - the
buyer edit route's current-items set) and the current-items load in
lib/order-edit-server.ts. PostgREST failed both reads outright, the
code read `data ?? []`, and every buyer surface rendered an order
with zero items. The buyer "Edit Your Order" form therefore loaded
no quantity fields, and the edit route filtered the submitted lines
against an empty current-items set, so any save failed with "An
order needs at least one item." The seller side was unaffected
because it reads items through the embedded `items:submission_items(*)`
join, which specifies no ordering.

**Fix:** drop the bogus `.order("created_at")` from both queries,
matching the seller join exactly. A note/address-only buyer edit now
saves (the executor's own item load is fixed too, so its diff/stock
reconciliation sees the real lines for both actors).

Files: lib/purchases-server.ts, lib/order-edit-server.ts.

## F2 MAJOR - Buyer payment standing went stale

**Root cause:** `paymentStanding()` (lib/payment-verification.ts)
only knew what was collected at submit (proof / TXID / payment_due).
It had no notion of the order's workflow status, so after the seller
marked the order Paid and then Shipped, the buyer detail still
computed "submitted" and printed "Payment submitted. The seller will
confirm it shortly."

**Fix:** `paymentStanding` accepts an optional `status`; Paid or any
later workflow state (ordered_from_vendor, in_production, packing,
partially_shipped, ready_for_pickup, shipped, direct_vendor_shipped,
done) returns the new `"confirmed"` standing, which supersedes the
others. Return states are deliberately excluded. The buyer purchase
detail passes its status and renders "Payment confirmed by the
seller." Callers without a status (the just-placed confirmation
panel) behave exactly as before.

Files: lib/payment-verification.ts, app/dashboard/purchases/[id]/page.tsx.

## F3 MAJOR - A failed coupon attempt discarded applied coupons

**Root cause:** in both checkout renderers, `applyCoupon()` validated
the candidate set and, on failure in single-code mode, ran
`setAppliedCoupons([])` - so with DELTA10 applied, typing a bogus
code and hitting Apply removed the working discount along with
showing the error. There was also no pending feedback on Apply.

**Fix:** both renderers resolve the attempt through the new shared
`resolveCouponApply()` in lib/coupons.ts: success replaces the
applied set with the freshly validated applications; failure returns
the existing set untouched (same array) with the error message. The
Apply button in both renderers now disables and reads "Applying…"
while validation is in flight.

Files: lib/coupons.ts, components/PublicOrderForm.tsx,
components/CheckoutForm.tsx.

## F4 MAJOR - Agreement blocks gated on non-required items

**Root cause:** `AgreementItem` had no required flag at all: the
data model treated every item as required consent, and both
renderers plus the submit route demanded every item checked. An
unmarked marketing opt-in inside an agreement block therefore
blocked checkout, and the error named only the block ("Please review
and agree: Demo agreements").

**Fix:** `AgreementItem.required?: boolean` (absent = optional;
items written before the flag read as optional, so the builder opts
items INTO gating). New shared helpers `agreementRequiredItems()` /
`agreementMissingRequired()` in lib/types.ts drive the client
validation in both renderers and the submit route identically, and
the error now names the missing required items' texts. The builder
editor gains a per-item "Required" toggle and corrected help copy;
buyer-facing required items render with a `*` marker. The block
answer semantics (`agreementAllChecked`, used as a condition source)
are unchanged.

Files: lib/types.ts, app/api/submit/route.ts,
components/PublicOrderForm.tsx, components/CheckoutForm.tsx,
components/builder-editors.tsx, components/form-ui.tsx.

## F5 MAJOR - Calculation block did not recalculate on slider input

**Root cause:** the renderers computed calculations over the RAW
answers (`withCalculationAnswers(blocks, answers)`). A price field's
seller preset and a slider's resting start value are displayed to
the buyer but are NOT in the raw answers until the buyer touches
those fields, and the engine treats a missing source as absent
(product runs over present sources only). At defaults (slider 4,
spend $25) both sources read absent, so the spread total showed
"-"; moving only the slider to 16 left the spend absent, so it
showed $16.00 (16 x identity); it corrected only when the spend
field was retyped and finally entered the answers.

**Fix:** both renderers evaluate calculations over the
default-filled answers (`withCalculationAnswers(blocks,
withFieldDefaults(blocks, answers))`), so any single input change
recomputes from the values the buyer sees. The submit route fills
defaults before its calculation pass too, so the stored value
matches the displayed one.

Files: components/PublicOrderForm.tsx, components/CheckoutForm.tsx,
app/api/submit/route.ts.

## F6 MAJOR - Store-layout checkout skipped payment entirely

**Investigation:** CheckoutForm renders the identical payment
section as the list renderer when a booth has published payment
methods (same `payment_instructions` / `payment_proof` block cases,
same shared PaymentMethodsPanel); the E2E Storefront booth simply
has no published payment methods, so its checkout collected nothing.
The actual defect was downstream: `payment_due` at submit required
the Request-payment-later waiver (`payLater && nothing collected`),
so that order was recorded not-due with standing "unpaid". The buyer
detail gates the Pay & Upload Proof section on `payment_due`, and
the payment attach route refuses non-due orders - the buyer was
told "Payment is still to be made with the seller" with no way to
pay.

**Fix:** the submit route now records `payment_due` whenever nothing
was collected with the order (no proof upload and no TXID),
regardless of layout or the pay-later flag; a buyer who attached
either is never recorded due. The buyer detail's pay section gains
its "Pay & upload proof" heading. The seller notification's
payment-due line no longer claims every due order came from
Request payment later.

Files: app/api/submit/route.ts, lib/notify.ts,
app/dashboard/purchases/[id]/page.tsx.

## F7 MINOR - MOQ invisible until submit failed

**Fix:** when `settings.moq > 0` and the form has no `moq_progress`
block (which already carries the message as a load bar), a plain
"Minimum order: N items" note renders near the products: in the list
renderer's Products section, above the store grid in Storefront,
and on the cart card in the store checkout. Enforcement is
unchanged.

Files: components/PublicOrderForm.tsx, components/CheckoutForm.tsx,
components/Storefront.tsx.

## F8 MINOR - Unpublished booth showed a bare Next.js 404

**Fix:** app/f/[slug]/page.tsx: when the anon (published-only)
lookup misses, the service role checks whether the slug exists at
all. An existing-but-unpublished/draft slug renders a branded
BoothForm page ("This booth is not currently available"); a truly
unknown slug keeps `notFound()`. Without a service-role client the
404 stands, as before.

Files: app/f/[slug]/page.tsx.

## F9 MINOR - Settings API key reveal survived revocation

**Root cause:** the one-time reveal lived in a bare `freshKey`
string state untied to the key row, and `revokeKey` never cleared
it, so the full key of a just-revoked key stayed on screen.

**Fix:** the reveal is stored as `{ id, key }`; revoking or deleting
that key clears it, and a new create replaces it. Revoked keys gain
a Delete action (hard delete via the browser client; the
`api_keys: owner manage` RLS policy already permits delete, so no
migration). Create errors now surface in a message line instead of
being stuffed into the reveal banner.

Files: components/SettingsClient.tsx.

## F10 MINOR batch

(a) **Calculation answers in seller views.** The seller order detail
and the orders table printed the raw stored answer ("400") while
buyer-facing surfaces format by display mode ("$400.00"). Both now
route calculation answers through the new
`formatCalculationAnswer()` (lib/calculations.ts).

(b) **"1orders" in My Booths.** The count line is now one template
string: "1 order" / "N orders", spacing and pluralization correct.

(c) **Duplicate Back buttons.** On the final page of a paginated
checkout with a cover step, the action bar showed both "← Back"
(to cover) and "← Previous" (previous page). The cover Back now
renders only when not past the first page; "← Previous" wins
there. (First page still offers Back to cover.)

(d) **My Purchases buyer name / order number.** Rows now show
"Placed as {buyer_name}" (the name entered at checkout) and the
purchase detail header shows the order's buyer name + contact,
instead of surfacing only the account/seller profile name. The
order number already rendered whenever one exists (`#CODE`);
orders with no recorded number still read "Order".

(e) **Confirmation screen breakdown + copy.** `PlacedInfo` /
`PlacedDetails` now carry subtotal, discounts, effective shipping
(+ option name), and the payment adjustment, computed from the same
priced figures as the on-screen totals panel; both confirmation
screens (list + store) render the full breakdown above the Total,
matching the order detail. When payment was submitted with the
order (TXID or proof), the default confirmation copy now says the
payment was submitted and the seller will confirm it shortly,
instead of "will reach out about payment".

Files: lib/calculations.ts,
app/dashboard/forms/[id]/submissions/[oid]/page.tsx,
components/SubmissionsTable.tsx, components/BoothList.tsx,
components/PublicOrderForm.tsx, components/CheckoutForm.tsx,
components/Storefront.tsx, app/dashboard/purchases/page.tsx,
app/dashboard/purchases/[id]/page.tsx.

## Tests

`lib/fixes-round-2.test.mjs` (new, `node --test`, in the
pointer-drag pattern; `lib/test-alias-loader.mjs` maps the `@/lib`
alias and extensionless lib imports for plain node):

- F3: failed apply returns the identical applied array; successful
  apply replaces the set, stamps the fingerprint, clears the input.
- F4: missing-required set contains exactly the marked items;
  checking the optional opt-in changes nothing; legacy unflagged
  items never gate.
- F2: paid/shipped/done statuses read "confirmed" (including over
  payment_due); pre-Paid readings unchanged; no-status callers
  unchanged.
- F5: the renderer/submit pipeline yields 100 at defaults
  (4 x $25) and 400 after a slider-only change to 16.
- F10a: a stored "400" formats to "$400.00" for a currency calc.

F1, F6, F7, F8, F9 are data/UI wiring with no pure logic to unit
test; they are covered by tsc + the production build and should be
re-run through the live QA passes after deploy.
