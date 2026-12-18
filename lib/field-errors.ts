/**
 * Buyer-form validation errors and how they are presented (FIXES.md
 * fix 5). Both buyer renderers (PublicOrderForm, CheckoutForm) collect
 * FieldErr entries from their validate() passes; this module is the
 * single place that decides what the buyer sees, so the two surfaces
 * cannot drift apart.
 *
 * The discipline: every failure is stated ONCE, in one place.
 * - Each error renders inline at its own field/block via
 *   inlineErrorMap() (every key validate() can produce has an inline
 *   home in both renderers: field blocks, products/cart, customer
 *   info, address, the payment panel, payment proof).
 * - The bar banner (pagination bar / totals bar) is a roll-up ONLY:
 *   it appears when two or more fields need attention, where the
 *   count is information the inline messages do not carry. For a
 *   single failure the banner stays empty, because repeating the
 *   inline message in other words ("Please complete: Products."
 *   above "Add at least one product to your order.") is the duplicate
 *   this fixes.
 * Server/submit failures are not validation errors: the renderers
 * keep setting the banner text directly for those.
 */

export interface FieldErr {
  key: string;
  label: string;
  message: string;
}

/** Inline messages keyed by error key, for FieldError rendering. */
export function inlineErrorMap(errs: FieldErr[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const err of errs) map[err.key] = err.message;
  return map;
}

/**
 * The banner text for a set of validation errors: null unless there
 * are at least two, in which case a roll-up naming the first field
 * and the count of the rest.
 */
export function validationBanner(errs: FieldErr[]): string | null {
  if (errs.length < 2) return null;
  return `Please complete: ${errs[0].label} and ${errs.length - 1} more required fields.`;
}
