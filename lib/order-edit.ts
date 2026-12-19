import type { CouponHistory } from "./coupons";
import type { PriceResult } from "./pricing";
import {
  formatMoney,
  percentOfCents,
  type Coupon,
  type OrderAdjustments,
  type OrderEditChange,
  type OrderEditEntry,
  type SellerDiscount,
  type Submission,
  type SubmissionItem,
} from "./types";

/**
 * Edit Order decisions (P1-11). The DB-touching executor lives in
 * lib/order-edit-server.ts; everything here is pure so the whole edit
 * contract (seller discount math, coupon snapshot adjustments, the
 * field-level diff, history/adjustment parsing) is unit-testable
 * without a database.
 *
 * Spec status: the reference product's edit-order behaviour is help-doc [V] only -
 * the live audit could not verify it (their account had no orders).
 * The choices that had to be made are marked UNVERIFIED where they
 * occur.
 */

export const EMPTY_ADJUSTMENTS: OrderAdjustments = {
  seller_discount: null,
  seller_coupon: null,
};

// ------------------------------------------------------------ parsing
/**
 * Defensive reads of the two P1-11 jsonb columns. Rows read before the
 * order-edits migration runs have neither column (undefined); a row
 * whose jsonb was written by anything else could hold anything. Both
 * parsers return the empty shape rather than throwing, so every read
 * path (detail page, table, CSV, the next edit) tolerates absence.
 */
export function parseOrderAdjustments(raw: unknown): OrderAdjustments {
  if (!raw || typeof raw !== "object") return { ...EMPTY_ADJUSTMENTS };
  const r = raw as Record<string, unknown>;
  let sellerDiscount: OrderAdjustments["seller_discount"] = null;
  const sd = r.seller_discount;
  if (sd && typeof sd === "object") {
    const s = sd as Record<string, unknown>;
    if (
      (s.kind === "percent" || s.kind === "fixed") &&
      typeof s.value === "number" &&
      typeof s.discount_cents === "number"
    ) {
      sellerDiscount = {
        kind: s.kind,
        value: s.value,
        discount_cents: s.discount_cents,
      };
    }
  }
  let sellerCoupon: OrderAdjustments["seller_coupon"] = null;
  const sc = r.seller_coupon;
  if (sc && typeof sc === "object") {
    const s = sc as Record<string, unknown>;
    if (
      typeof s.coupon_id === "string" &&
      typeof s.code === "string" &&
      typeof s.discount_cents === "number"
    ) {
      sellerCoupon = {
        coupon_id: s.coupon_id,
        code: s.code,
        discount_cents: s.discount_cents,
      };
    }
  }
  return { seller_discount: sellerDiscount, seller_coupon: sellerCoupon };
}

export function parseEditHistory(raw: unknown): OrderEditEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: OrderEditEntry[] = [];
  for (const e of raw) {
    if (!e || typeof e !== "object") continue;
    const r = e as Record<string, unknown>;
    if (typeof r.at !== "string" || !Array.isArray(r.changes)) continue;
    const changes: OrderEditChange[] = [];
    for (const c of r.changes) {
      if (!c || typeof c !== "object") continue;
      const cr = c as Record<string, unknown>;
      if (typeof cr.field !== "string" || typeof cr.label !== "string") continue;
      changes.push({
        field: cr.field,
        label: cr.label,
        from: typeof cr.from === "string" ? cr.from : null,
        to: typeof cr.to === "string" ? cr.to : null,
      });
    }
    out.push({
      at: r.at,
      actor: typeof r.actor === "string" ? r.actor : "",
      actor_email: typeof r.actor_email === "string" ? r.actor_email : null,
      actor_kind: r.actor_kind === "buyer" ? "buyer" : "seller",
      changes,
      total_before_cents:
        typeof r.total_before_cents === "number" ? r.total_before_cents : 0,
      total_after_cents:
        typeof r.total_after_cents === "number" ? r.total_after_cents : 0,
      buyer_notified: r.buyer_notified === true,
      seller_notified: r.seller_notified === true,
    });
  }
  return out;
}

// ------------------------------------------------------ seller discount
/**
 * What a seller manual discount takes off an order, in cents. The base
 * is the merchandise total AFTER every engine discount (promos, sale,
 * buyer coupons, seller coupon): the seller discount is the last word
 * on merchandise, figured after the engine has run, and it never
 * touches shipping or the payment adjustment. Percent is rounded
 * half-up like every other percent in the engine (percentOfCents);
 * fixed is capped at the base; the
 * result is also capped at the order total so an edit can never drive
 * a total negative. UNVERIFIED: the reference product does not document the base a
 * seller discount is figured on; post-discount merchandise is the
 * reading that keeps subtotal - discounts + shipping + adjustment
 * reconciling exactly with the stored total.
 */
export function computeSellerDiscountCents(
  spec: { kind: "percent" | "fixed"; value: number } | null | undefined,
  priced: Pick<PriceResult, "subtotal_cents" | "discount_cents" | "total_cents">,
): number {
  if (!spec || !(spec.value > 0)) return 0;
  const base = Math.max(0, priced.subtotal_cents - priced.discount_cents);
  if (base <= 0) return 0;
  const raw =
    spec.kind === "percent"
      ? percentOfCents(base, Math.min(100, spec.value))
      : Math.min(Math.round(spec.value), base);
  return Math.max(0, Math.min(raw, priced.total_cents));
}

/** Human line for a seller discount spec: "10%" or "$5.00". */
export function describeSellerDiscount(
  spec: { kind: "percent" | "fixed"; value: number } | null | undefined,
): string | null {
  if (!spec) return null;
  return spec.kind === "percent" ? `${spec.value}%` : formatMoney(spec.value);
}

export function sellerDiscountSpecsEqual(
  a: { kind: "percent" | "fixed"; value: number } | null | undefined,
  b: { kind: "percent" | "fixed"; value: number } | null | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.kind === b.kind && a.value === b.value;
}

// ------------------------------------------- coupon snapshots for re-pricing
/**
 * The coupon row as the pricing engine should see it when RE-pricing
 * an order that already redeemed it: this order's own counted
 * redemption is backed out of uses / budget_used_cents, because the
 * engine's limit checks (and the history checks) must judge the order
 * as if it were being placed now, not fail it for its own past
 * redemption. The authoritative re-check still happens under lock in
 * set_order_coupon_state, after the old redemption is released.
 */
export function backOutOwnRedemption(
  coupon: Coupon,
  ownDiscountCents: number | null,
): Coupon {
  if (ownDiscountCents == null) return coupon;
  return {
    ...coupon,
    uses: Math.max(0, coupon.uses - 1),
    budget_used_cents: Math.max(0, coupon.budget_used_cents - ownDiscountCents),
  };
}

/**
 * The seller-applied coupon with its limits stripped (the "limit
 * bypass"): usage caps, lifetime budget, per-customer and first-order
 * limits, active flag, and expiry do not gate a coupon the seller
 * deliberately applies to an order they manage. Applicability still
 * applies: scope, minimums, and stacking rules are the coupon's terms,
 * not its limits, so the engine still enforces those.
 */
export function bypassCouponLimits(coupon: Coupon): Coupon {
  return {
    ...coupon,
    max_uses: null,
    discount_budget_cents: null,
    per_customer_limit: null,
    first_order_only: false,
    is_active: true,
    expires_at: null,
  };
}

/**
 * The buyer's coupon history with THIS order taken out of it, for the
 * same reason as backOutOwnRedemption: loadCouponHistory counts this
 * order's own unreleased redemptions and the order itself as a prior
 * order. ownUsesByCouponId carries this order's counted use per coupon
 * (from its unreleased redemption rows; the legacy single-code path
 * contributes one use for its code's coupon).
 */
export function backOutOwnHistory(
  history: CouponHistory,
  args: {
    orderCountsAsPrior: boolean; // this order is non-cancelled and the history was loaded with its contact
    ownUsesByCouponId: Record<string, number>;
  },
): CouponHistory {
  const buyerUsesByCouponId: Record<string, number> = {
    ...history.buyerUsesByCouponId,
  };
  for (const [couponId, n] of Object.entries(args.ownUsesByCouponId)) {
    const next = (buyerUsesByCouponId[couponId] ?? 0) - n;
    if (next > 0) buyerUsesByCouponId[couponId] = next;
    else delete buyerUsesByCouponId[couponId];
  }
  return {
    buyerPriorOrders: Math.max(
      0,
      history.buyerPriorOrders - (args.orderCountsAsPrior ? 1 : 0),
    ),
    buyerUsesByCouponId,
  };
}

// ------------------------------------------------------------- the diff
export interface EditDiffSides {
  items: { product_id: string | null; variant_id: string | null; product_name: string; variant_name: string | null; quantity: number }[];
  buyer_name: string;
  buyer_first_name: string | null;
  buyer_last_name: string | null;
  buyer_username: string | null;
  buyer_contact: string;
  buyer_notes: string | null;
  address: Record<string, string> | null;
  shipping_name: string | null;
  coupon_codes: string[];
  seller_discount: { kind: "percent" | "fixed"; value: number } | null;
  seller_coupon_code: string | null;
}

const ADDRESS_LABELS: Record<string, string> = {
  name: "Address name",
  line1: "Address line 1",
  line2: "Address line 2",
  city: "Address city",
  state: "Address state",
  postal: "Address ZIP / postal code",
  country: "Address country",
};

function itemKey(i: { product_id: string | null; variant_id: string | null; product_name: string; variant_name: string | null }): string {
  return `${i.product_id ?? i.product_name}::${i.variant_id ?? i.variant_name ?? ""}`;
}

function itemLabel(i: { product_name: string; variant_name: string | null }): string {
  return i.variant_name ? `${i.product_name} (${i.variant_name})` : i.product_name;
}

/**
 * The field-level diff between an order as stored and an order as an
 * edit will save it. Every change is a human phrase with from/to, used
 * verbatim in the edit history and in the buyer notification email.
 * Item changes are keyed by product + variant; a line whose quantity
 * changed is a quantity change, a line only on one side is an
 * add/remove. Totals are NOT a change entry (the history entry carries
 * total_before/after itself).
 */
export function diffOrderEdit(before: EditDiffSides, after: EditDiffSides): OrderEditChange[] {
  const changes: OrderEditChange[] = [];

  const beforeItems = new Map(before.items.map((i) => [itemKey(i), i]));
  const afterItems = new Map(after.items.map((i) => [itemKey(i), i]));
  for (const [key, a] of afterItems) {
    const b = beforeItems.get(key);
    if (!b) {
      changes.push({
        field: "items",
        label: `Added item: ${itemLabel(a)}`,
        from: null,
        to: `${a.quantity} × ${itemLabel(a)}`,
      });
    } else if (b.quantity !== a.quantity) {
      changes.push({
        field: "items",
        label: `${itemLabel(a)} quantity`,
        from: String(b.quantity),
        to: String(a.quantity),
      });
    }
  }
  for (const [key, b] of beforeItems) {
    if (!afterItems.has(key)) {
      changes.push({
        field: "items",
        label: `Removed item: ${itemLabel(b)}`,
        from: `${b.quantity} × ${itemLabel(b)}`,
        to: null,
      });
    }
  }

  const textField = (
    field: string,
    label: string,
    from: string | null,
    to: string | null,
  ) => {
    const f = (from ?? "").trim();
    const t = (to ?? "").trim();
    if (f !== t) changes.push({ field, label, from: f || null, to: t || null });
  };
  textField("buyer_name", "Buyer name", before.buyer_name, after.buyer_name);
  textField("buyer_first_name", "Buyer first name", before.buyer_first_name, after.buyer_first_name);
  textField("buyer_last_name", "Buyer last name", before.buyer_last_name, after.buyer_last_name);
  textField("buyer_username", "Buyer username", before.buyer_username, after.buyer_username);
  textField("buyer_contact", "Buyer contact", before.buyer_contact, after.buyer_contact);
  textField("buyer_notes", "Buyer notes", before.buyer_notes, after.buyer_notes);
  textField("shipping", "Shipping", before.shipping_name, after.shipping_name);

  const addrKeys = new Set([
    ...Object.keys(before.address ?? {}),
    ...Object.keys(after.address ?? {}),
  ]);
  for (const key of addrKeys) {
    textField(
      `address.${key}`,
      ADDRESS_LABELS[key] ?? `Address ${key}`,
      before.address?.[key] ?? null,
      after.address?.[key] ?? null,
    );
  }

  for (const code of before.coupon_codes) {
    if (!after.coupon_codes.includes(code)) {
      changes.push({
        field: "coupons",
        label: `Coupon removed: ${code}`,
        from: code,
        to: null,
      });
    }
  }

  if (!sellerDiscountSpecsEqual(before.seller_discount, after.seller_discount)) {
    changes.push({
      field: "seller_discount",
      label: "Seller discount",
      from: describeSellerDiscount(before.seller_discount),
      to: describeSellerDiscount(after.seller_discount),
    });
  }
  if ((before.seller_coupon_code ?? null) !== (after.seller_coupon_code ?? null)) {
    changes.push({
      field: "seller_coupon",
      label: "Seller-applied coupon",
      from: before.seller_coupon_code,
      to: after.seller_coupon_code,
    });
  }

  return changes;
}

/** One-line rendering of a change, for emails and the history list. */
export function describeEditChange(c: OrderEditChange): string {
  if (c.from && c.to) return `${c.label}: ${c.from} → ${c.to}`;
  if (c.to) return c.field === "items" ? c.to : `${c.label}: ${c.to}`;
  if (c.from) return c.field === "items" ? c.label : `${c.label}: ${c.from} (removed)`;
  return c.label;
}

// ------------------------------------------------------ history entries
export function buildEditEntry(args: {
  actor: string;
  actorEmail: string | null;
  /** "seller" (default, the P1-11 editor) or "buyer" (P1-12 Edit Your Order). */
  actorKind?: "seller" | "buyer";
  changes: OrderEditChange[];
  totalBeforeCents: number;
  totalAfterCents: number;
  buyerNotified: boolean;
  /** Buyer edits notify the seller instead; recorded on the entry. */
  sellerNotified?: boolean;
  now?: Date;
}): OrderEditEntry {
  return {
    at: (args.now ?? new Date()).toISOString(),
    actor: args.actor,
    actor_email: args.actorEmail,
    actor_kind: args.actorKind ?? "seller",
    changes: args.changes,
    total_before_cents: args.totalBeforeCents,
    total_after_cents: args.totalAfterCents,
    buyer_notified: args.buyerNotified,
    seller_notified: args.sellerNotified ?? false,
  };
}

/** The diff sides for an order as currently stored (the "before"). */
export function diffSidesFromSubmission(
  submission: Submission,
  items: SubmissionItem[],
): EditDiffSides {
  const adjustments = parseOrderAdjustments(submission.adjustments);
  return {
    items: items.map((i) => ({
      product_id: i.product_id,
      variant_id: i.variant_id,
      product_name: i.product_name,
      variant_name: i.variant_name,
      quantity: i.quantity,
    })),
    buyer_name: submission.buyer_name,
    buyer_first_name: submission.buyer_first_name,
    buyer_last_name: submission.buyer_last_name,
    buyer_username: submission.buyer_username,
    buyer_contact: submission.buyer_contact,
    buyer_notes: submission.buyer_notes,
    address: submission.address,
    shipping_name: submission.shipping_name,
    coupon_codes:
      submission.coupon_codes && submission.coupon_codes.length
        ? [...submission.coupon_codes]
        : submission.coupon_code
          ? [submission.coupon_code]
          : [],
    seller_discount: adjustments.seller_discount
      ? { kind: adjustments.seller_discount.kind, value: adjustments.seller_discount.value }
      : null,
    seller_coupon_code: adjustments.seller_coupon?.code ?? null,
  };
}

export type { SellerDiscount };
