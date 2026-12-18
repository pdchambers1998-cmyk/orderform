import { formatMoney, type Coupon, type SubmissionStatus } from "./types";

/**
 * Coupon engine v2 decisions (P0-6).
 *
 * The discount MATH lives in lib/pricing.ts (the one pricing engine);
 * this module holds the pure decisions around it - code normalization,
 * buyer-facing copy, limit failure messages, the cancel/un-cancel
 * transition decision - plus the server-side redemption bookkeeping
 * contract with the Postgres RPC `set_order_coupon_state` (see
 * supabase/migration-2026-12-17-coupons.sql). That RPC locks the
 * submission and coupon rows, verifies every limit before moving any
 * counter, and flips `submissions.coupons_applied` in the same
 * transaction, so a redemption is counted exactly once and released
 * exactly once - the stock_applied discipline from P0-3, applied to
 * coupons. This module is unit-testable without a database.
 */

/** the reference product: "Allow Multiple Coupon Codes" permits up to 5 codes per order. */
export const MAX_COUPON_CODES = 5;

// ------------------------------------------------- checkout apply flow
/** One validated coupon application, as /api/coupon returns it. */
export interface CouponApplicationLike {
  code: string;
  description: string;
  merchandise_cents: number;
  shipping_cents: number;
  discount_cents: number;
}

/** The /api/coupon validation result the checkout Apply button consumes. */
export interface CouponApplyValidation {
  ok?: boolean;
  applications?: CouponApplicationLike[];
  discount_cents?: number;
  error?: string;
}

export interface CouponApplyOutcome<T> {
  /** The applied set after this attempt (see resolveCouponApply). */
  applied: T[];
  /** The message to show the buyer (success line or the failure). */
  message: string;
  /** True only on success: the input clears for the next code. */
  clearInput: boolean;
}

/**
 * Resolve one Apply attempt against the coupons already on the order
 * (FIXES-ROUND-2 F3). A SUCCESS replaces the applied set with the
 * freshly validated applications (single-code mode: the new code
 * replaces the old, the documented behavior). A FAILURE leaves the
 * existing set completely untouched: a typo'd second code must never
 * silently discard a working discount. Both checkout renderers route
 * through here so the rule cannot drift between them.
 */
export function resolveCouponApply<T extends CouponApplicationLike & { fingerprint: string }>(
  existing: T[],
  validation: CouponApplyValidation,
  fingerprint: string,
  formatDiscount: (cents: number) => string,
): CouponApplyOutcome<T> {
  if (validation.ok && validation.applications) {
    return {
      applied: validation.applications.map(
        (a) => ({ ...a, fingerprint }) as T,
      ),
      message: `Applied: -${formatDiscount(validation.discount_cents ?? 0)}`,
      clearInput: true,
    };
  }
  return {
    applied: existing,
    message: validation.error ?? "That code is not valid.",
    clearInput: false,
  };
}

/**
 * Resolve an automatic coupon REFRESH (post-rebuild fix, Dec 18,
 * 2026): the cart or shipping changed after codes were applied, so
 * the priced snapshot is stale. The old behavior zeroed the discounts
 * while keeping the chips "applied" and told the buyer to re-apply,
 * which the already-applied guard then refused: a dead end. Now the
 * renderers re-check automatically and this function decides the
 * outcome from the validation results they gathered:
 *
 * - combined (all codes together) ok: the set is re-priced from the
 *   fresh applications, stamped with the current fingerprint.
 * - combined fails: codes that also fail SOLO are genuinely dead
 *   (minimum no longer met, expired, ...) and are removed, named,
 *   with their solo error as the reason. Survivors are re-priced
 *   together (survivorsCombined).
 * - combined fails but every code passes solo (an interaction-only
 *   failure, e.g. exclusivity): keep the first code at its solo
 *   pricing and drop the rest with the combined error as the reason.
 *
 * No code ever disappears silently: anything not in the returned
 * applied set appears in `removed` with a reason, and the message
 * names them for the buyer.
 */
export interface CouponRefreshOutcome<T> {
  applied: T[];
  removed: { code: string; reason: string }[];
  message: string | null;
}

export function resolveCouponRefresh<
  T extends CouponApplicationLike & { fingerprint: string },
>(args: {
  existing: T[];
  combined: CouponApplyValidation;
  solo: Map<string, CouponApplyValidation>;
  survivorsCombined: CouponApplyValidation | null;
  fingerprint: string;
}): CouponRefreshOutcome<T> {
  const { existing, combined, solo, survivorsCombined, fingerprint } = args;
  const stamp = (apps: CouponApplicationLike[]): T[] =>
    apps.map((a) => ({ ...a, fingerprint }) as T);
  if (combined.ok && combined.applications) {
    return { applied: stamp(combined.applications), removed: [], message: null };
  }
  const codes = existing.map((c) => c.code);
  const failures = codes.filter((c) => !solo.get(c)?.ok);
  const survivors = codes.filter((c) => solo.get(c)?.ok);
  const removed: { code: string; reason: string }[] = failures.map((code) => ({
    code,
    reason: solo.get(code)?.error ?? combined.error ?? "That code is not valid.",
  }));
  let applied: T[] = [];
  if (survivors.length === 1) {
    const s = solo.get(survivors[0]);
    if (s?.ok && s.applications) applied = stamp(s.applications);
  } else if (survivors.length > 1) {
    if (survivorsCombined?.ok && survivorsCombined.applications) {
      applied = stamp(survivorsCombined.applications);
    } else {
      const first = solo.get(survivors[0]);
      if (first?.ok && first.applications) applied = stamp(first.applications);
      for (const code of survivors.slice(1)) {
        removed.push({
          code,
          reason:
            survivorsCombined?.error ?? combined.error ?? "That code can't be combined.",
        });
      }
    }
  }
  // Safety sweep: a code that ends up neither applied nor removed
  // would vanish silently; name it with the combined reason instead.
  const appliedCodes = new Set(applied.map((a) => a.code));
  for (const code of codes) {
    if (!appliedCodes.has(code) && !removed.some((r) => r.code === code)) {
      removed.push({ code, reason: combined.error ?? "That code is not valid." });
    }
  }
  const message = removed.length
    ? `Removed ${removed.map((r) => `${r.code} (${r.reason})`).join(", ")}.`
    : null;
  return { applied, removed, message };
}

/**
 * What the pricing engine needs to know about the buyer's history to
 * enforce the history-based limits (per-customer uses, first-order-only).
 * Assembled server-side from submissions + coupon_redemptions; absent
 * when the buyer's contact is unknown (live check without a contact),
 * in which case those two limits are skipped here and enforced at
 * submit time by the routes and the RPC.
 */
export interface CouponHistory {
  /** The buyer's non-cancelled orders on this form (any coupon or none). */
  buyerPriorOrders: number;
  /** The buyer's unreleased redemption count per coupon id. */
  buyerUsesByCouponId: Record<string, number>;
}

/**
 * Normalize buyer-supplied codes: trim, uppercase, drop blanks and
 * duplicates. With multiple codes off, the reference product semantics are "a new
 * code replaces the current one", so only the LAST code survives.
 * The 5-code cap is enforced by the callers (routes), not here, so
 * they can phrase the refusal.
 */
export function normalizeCouponCodes(
  input: (string | null | undefined)[],
  allowMultiple: boolean,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const code = (raw ?? "").trim().toUpperCase();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
  }
  if (!allowMultiple && out.length > 1) return out.slice(-1);
  return out;
}

/** Short buyer-facing summary of what a coupon does, the reference product chip style. */
export function describeCoupon(
  c: Pick<
    Coupon,
    | "kind"
    | "value"
    | "buy_qty"
    | "get_qty"
    | "get_percent"
    | "shipping_discount_kind"
    | "shipping_discount_value"
  >,
): string {
  let main: string;
  switch (c.kind) {
    case "percent":
      main = `${c.value}% off eligible items`;
      break;
    case "fixed":
      main = `${formatMoney(c.value)} off eligible items`;
      break;
    case "percent_products":
      main = `${c.value}% off selected items`;
      break;
    case "fixed_products":
      main = `${formatMoney(c.value)} off each selected item`;
      break;
    case "percent_highest":
      main = `${c.value}% off the highest-priced item`;
      break;
    case "buy_x_get_y": {
      const buy = c.buy_qty ?? 0;
      const get = c.get_qty ?? 0;
      const pct = c.get_percent ?? 100;
      main =
        pct >= 100
          ? `Buy ${buy}, get ${get} free`
          : `Buy ${buy}, get ${get} at ${pct}% off`;
      break;
    }
  }
  let ship = "";
  if (c.shipping_discount_kind === "free") ship = "free shipping";
  else if (c.shipping_discount_kind === "percent")
    ship = `${c.shipping_discount_value}% off shipping`;
  else if (c.shipping_discount_kind === "fixed")
    ship = `${formatMoney(c.shipping_discount_value)} off shipping`;
  if (!ship) return main;
  // A zero-value merchandise coupon exists only for its shipping
  // discount (the "Free or discounted shipping" template).
  const merchIsZero =
    (c.kind === "percent" || c.kind === "fixed") && c.value <= 0;
  if (merchIsZero) return ship.charAt(0).toUpperCase() + ship.slice(1);
  return `${main} + ${ship}`;
}

/** Limit failure codes shared by lib/pricing.ts and the RPC. */
export type CouponFailureCode =
  | "not_found"
  | "inactive"
  | "expired"
  | "max_uses"
  | "budget"
  | "per_customer"
  | "first_order"
  | "exclusive"
  | "sale_blocked";

export const COUPON_FAILURE_MESSAGES: Record<CouponFailureCode, string> = {
  not_found: "That coupon code is not valid.",
  inactive: "That code is no longer active.",
  expired: "That code has expired.",
  max_uses: "That code has reached its usage limit.",
  budget: "That code has reached its discount budget.",
  per_customer: "That code has reached its per-customer limit.",
  first_order: "That code is for first orders only.",
  exclusive: "That code can't be combined with other coupon codes.",
  sale_blocked: "That code can't be used during the current sale.",
};

/** Buyer-facing per-customer limit copy, singular/plural aware. */
export function perCustomerMessage(limit: number): string {
  return limit === 1
    ? "That code is limited to one use per customer."
    : `That code is limited to ${limit} uses per customer.`;
}

/** Shape of a limit failure from the set_order_coupon_state RPC. */
export interface CouponFailure {
  code: string;
  coupon_id?: string;
  coupon_code?: string;
  limit?: number;
  message?: string;
}

/** Shape returned by the set_order_coupon_state RPC. */
export interface CouponAdjustResult {
  ok: boolean;
  changed?: boolean;
  error?: string;
  failure?: CouponFailure;
}

/** Format an RPC failure with the same copy the pricing engine uses. */
export function formatCouponFailure(failure: CouponFailure): string {
  if (failure.code === "per_customer" && failure.limit != null) {
    return perCustomerMessage(failure.limit);
  }
  const known = COUPON_FAILURE_MESSAGES[failure.code as CouponFailureCode];
  if (known) return known;
  return failure.message ?? "That coupon code is not valid.";
}

/**
 * One redemption line for the RPC / counters: the coupon and the total
 * discount (merchandise + shipping) it granted on this order.
 */
export interface CouponRedemptionInput {
  coupon_id: string;
  discount_cents: number;
}

export type CouponTransition = "apply" | "release" | null;

/**
 * Which redemption action (if any) a status change needs, given the
 * order's current coupons_applied flag (mirrors stockTransitionFor):
 * - into "cancelled" with redemptions counted   -> release them (once)
 * - out of "cancelled" with redemptions released -> re-apply (once)
 * - anything else -> no counter movement
 */
export function couponTransitionFor(
  prev: SubmissionStatus,
  next: SubmissionStatus,
  couponsApplied: boolean,
): CouponTransition {
  if (next === "cancelled" && prev !== "cancelled") {
    return couponsApplied ? "release" : null;
  }
  if (prev === "cancelled" && next !== "cancelled") {
    return couponsApplied ? null : "apply";
  }
  return null;
}

/**
 * Canonical comparison key for a set of redemption amounts: one entry
 * per coupon (duplicates summed, as the RPC aggregates them), sorted.
 * Two sets with the same key are interchangeable for bookkeeping.
 */
export function redemptionSetKey(
  rows: { coupon_id: string; discount_cents: number }[],
): string {
  const byCoupon = new Map<string, number>();
  for (const r of rows) {
    byCoupon.set(r.coupon_id, (byCoupon.get(r.coupon_id) ?? 0) + r.discount_cents);
  }
  return [...byCoupon.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, d]) => `${id}:${d}`)
    .join("|");
}

/** One coupon_redemptions row as the edit path reads it. */
export interface RecordedRedemption {
  coupon_id: string;
  discount_cents: number;
  released: boolean;
}

export type CouponReconciliation =
  | { kind: "none" }
  | {
      kind: "release_apply";
      applications: CouponRedemptionInput[];
    }
  | {
      kind: "sync_released";
      applications: CouponRedemptionInput[];
      removeCouponIds: string[];
    };

/**
 * How an order EDIT keeps its coupon redemptions consistent (P1-11),
 * given the order's recorded redemption state and the applications the
 * re-pricing just computed. The invariant this maintains:
 * coupon_redemptions rows always mirror the order's CURRENT buyer
 * coupon applications, and the counters count them exactly while
 * coupons_applied is true.
 *
 * - Non-cancelled, counted (coupons_applied): if the computed set
 *   differs from the counted set, release the old set and apply the
 *   new one through set_order_coupon_state (the same exactly-once
 *   path cancel/un-cancel uses). Identical sets move nothing.
 * - Legacy orders (counted, but no rows: only the single coupon_code
 *   was recorded, its discount never tracked): any cart change or
 *   coupon-set change converts them to row-based bookkeeping via the
 *   same release/apply (the release uses the RPC's legacy fallback;
 *   the apply records the correct current amounts).
 * - Cancelled (already released): counters must not move. The rows
 *   are synced to the new amounts in place (still released) so a
 *   later un-cancel re-applies what the order actually grants now,
 *   not what it granted before the edit.
 * - Never counted (bookkeeping was unavailable at submit): nothing to
 *   reconcile; the stored codes/breakdown update and that is all.
 */
export function decideCouponReconciliation(args: {
  status: SubmissionStatus;
  couponsApplied: boolean;
  recorded: RecordedRedemption[];
  legacyCouponId: string | null;
  newApplications: CouponRedemptionInput[];
  cartChanged: boolean;
}): CouponReconciliation {
  const newKey = redemptionSetKey(args.newApplications);
  const newCouponIds = new Set(args.newApplications.map((a) => a.coupon_id));

  if (args.status === "cancelled") {
    const recordedKey = redemptionSetKey(args.recorded);
    const legacyOnly =
      args.recorded.length === 0 && args.legacyCouponId != null;
    if (!args.cartChanged && !legacyOnly && newKey === recordedKey) {
      return { kind: "none" };
    }
    if (!args.cartChanged && legacyOnly) {
      // Legacy cancelled order, untouched cart: the coupon_code
      // fallback on un-cancel still describes it. Nothing to sync.
      const legacyKept =
        args.newApplications.length === 1 &&
        args.newApplications[0].coupon_id === args.legacyCouponId;
      if (legacyKept) return { kind: "none" };
    }
    return {
      kind: "sync_released",
      applications: args.newApplications,
      removeCouponIds: args.recorded
        .map((r) => r.coupon_id)
        .filter((id) => !newCouponIds.has(id)),
    };
  }

  if (!args.couponsApplied) return { kind: "none" };

  const counted = args.recorded.filter((r) => !r.released);
  if (counted.length === 0 && args.recorded.length === 0) {
    // Legacy counted order (no rows at all).
    if (!args.cartChanged && args.legacyCouponId != null) {
      const legacyKept =
        args.newApplications.length === 1 &&
        args.newApplications[0].coupon_id === args.legacyCouponId;
      if (legacyKept) return { kind: "none" };
    }
    return { kind: "release_apply", applications: args.newApplications };
  }

  if (redemptionSetKey(counted) === newKey) return { kind: "none" };
  return { kind: "release_apply", applications: args.newApplications };
}

/** A random buyer-typable code, the reference product's "leave blank to auto-generate". */
export function generateCouponCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

/**
 * the reference product's 11 coupon templates (audit section 7) as quick-start
 * presets. A template is only a prefill: every one of them maps onto
 * the six coupon kinds plus the min/shipping fields, so there is no
 * per-template engine. Approximations, by design:
 * - "Spend X, receive Y off" = fixed off with a min subtotal.
 * - "Buy more, save more" = a percent tier expressed as one coupon
 *   with a min item count (true multi-tier needs several coupons).
 * - "Gift with purchase" = buy X of a product, get 1 of it free
 *   (buy_x_get_y targets the selected products themselves).
 * - "Build a bundle" = percent off the selected bundle items.
 */
export interface CouponTemplate {
  key: string;
  label: string;
  fields: Partial<Coupon>;
}

export const COUPON_TEMPLATES: CouponTemplate[] = [
  {
    key: "percent_order",
    label: "Percentage off entire order",
    fields: { kind: "percent", value: 10 },
  },
  {
    key: "fixed_order",
    label: "Fixed amount off entire order",
    fields: { kind: "fixed", value: 500 },
  },
  {
    key: "percent_products",
    label: "Percentage off selected products",
    fields: { kind: "percent_products", value: 10 },
  },
  {
    key: "fixed_products",
    label: "Fixed amount off each selected item",
    fields: { kind: "fixed_products", value: 100 },
  },
  {
    key: "percent_highest",
    label: "Percentage off highest-priced item",
    fields: { kind: "percent_highest", value: 25 },
  },
  {
    key: "buy_x_get_y",
    label: "Buy X, Get Y",
    fields: { kind: "buy_x_get_y", buy_qty: 2, get_qty: 1, get_percent: 100 },
  },
  {
    key: "spend_x_get_y",
    label: "Spend X, receive Y off",
    fields: { kind: "fixed", value: 1000, min_subtotal_cents: 5000 },
  },
  {
    key: "buy_more_save_more",
    label: "Buy more, save more",
    fields: { kind: "percent", value: 15, min_items: 5 },
  },
  {
    key: "gift_with_purchase",
    label: "Gift with purchase",
    fields: { kind: "buy_x_get_y", buy_qty: 1, get_qty: 1, get_percent: 100 },
  },
  {
    key: "bundle",
    label: "Build a bundle",
    fields: { kind: "percent_products", value: 20 },
  },
  {
    key: "shipping",
    label: "Free or discounted shipping",
    fields: { kind: "percent", value: 0, shipping_discount_kind: "free" },
  },
];

/** The full default field set for a brand-new coupon (draft or row). */
export function newCouponFields(): Omit<Coupon, "id" | "form_id" | "uses"> {
  return {
    code: "",
    name: null,
    campaign_name: null,
    kind: "percent",
    value: 10,
    product_ids: [],
    buy_qty: null,
    get_qty: null,
    get_percent: null,
    shipping_discount_kind: "none",
    shipping_discount_value: 0,
    min_subtotal_cents: null,
    min_items: null,
    max_uses: null,
    per_customer_limit: null,
    first_order_only: false,
    max_discount_cents: null,
    discount_budget_cents: null,
    budget_used_cents: 0,
    stacking_mode: "stackable",
    expires_at: null,
    is_active: true,
  };
}
