import {
  COUPON_FAILURE_MESSAGES,
  perCustomerMessage,
  type CouponHistory,
} from "./coupons";
import {
  freeShippingOfferCents,
  listUnitPriceFor,
  paymentMethodPublished,
  saleIsLive,
  unitPriceFor,
  variantPublished,
  type Coupon,
  type FormSale,
  type PaymentMethod,
  type Product,
  type Promotion,
  type ShippingOption,
} from "./types";

export type { CouponHistory } from "./coupons";

/** One applied coupon's share of the order's discount (P0-6). */
export interface CouponApplication {
  coupon: Coupon;
  merchandise_cents: number;
  shipping_cents: number;
  discount_cents: number; // merchandise + shipping
}

export interface CartItemInput {
  product_id: string;
  variant_id: string | null;
  quantity: number;
}

export interface PricedLine {
  product_id: string;
  product_name: string;
  variant_id: string | null;
  variant_name: string | null;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
}

export interface PriceResult {
  lines: PricedLine[];
  subtotal_cents: number; // merchandise after promos + sale, before coupon
  promo_discount_cents: number;
  sale_discount_cents: number;
  sale_name: string | null; // live sale's name when it discounted or freed shipping
  sale_summary: string[]; // buyer-facing sale lines ("July 4th Sale ...: -$X")
  coupon_discount_cents: number; // coupon merchandise discount only
  coupon_shipping_discount_cents: number; // coupon discount taken off shipping
  coupon_applications: CouponApplication[]; // per-code breakdown, in apply order
  coupons: Coupon[]; // the applied coupons (empty when coupon_error)
  discount_cents: number; // promo + sale + coupon merchandise
  shipping_cents: number;
  free_shipping_applied: boolean; // sale threshold zeroed a positive shipping charge
  // Payment method completeness (P0-7): the chosen method's adjustment,
  // signed cents (positive = surcharge, negative = discount), already
  // included in total_cents; payment_summary is its buyer-facing line;
  // payment_error is set when the method's transaction limit refuses
  // the order (the adjustment is then not applied).
  payment_adjustment_cents: number;
  payment_summary: string[];
  payment_error: string | null;
  total_cents: number;
  total_quantity: number;
  promo_summary: string[];
  coupon: Coupon | null;
  coupon_error: string | null;
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

// ------------------------------------------------------- payment methods
/**
 * The signed adjustment a payment method applies to an order total
 * (P0-7, "Limits & payment adjustment"): surcharges add, discounts
 * subtract, percents are figured on the total they adjust (floored,
 * like every other percent in this engine), and a fixed discount can
 * never take the total below zero. A negative configured value is a
 * save-validation error; the engine treats it as no adjustment.
 */
export function paymentAdjustmentCents(
  method: PaymentMethod | null | undefined,
  baseCents: number,
): number {
  if (!method) return 0;
  const kind = method.adjustment_kind ?? "none";
  const value = method.adjustment_value ?? 0;
  if (kind === "none" || !(value > 0) || baseCents <= 0) return 0;
  switch (kind) {
    case "surcharge_percent":
      return Math.floor((baseCents * Math.min(100, value)) / 100);
    case "surcharge_fixed":
      return Math.round(value);
    case "discount_percent":
      return -Math.floor((baseCents * Math.min(100, value)) / 100);
    case "discount_fixed":
      return -Math.min(Math.round(value), baseCents);
    default:
      return 0;
  }
}

/**
 * The method's transaction-limit refusal for an order total, or null
 * when the order fits (P0-7). A limit of 0 / null / unset is unlimited
 * (the reference product: "0 means unlimited."); an order exactly at the limit fits.
 * The limit is checked against the total BEFORE the method's own
 * adjustment: the limit caps the transaction, the adjustment is part
 * of how that transaction settles.
 */
export function paymentLimitError(
  method: PaymentMethod | null | undefined,
  totalCents: number,
): string | null {
  if (!method) return null;
  const limit = method.transaction_limit_cents ?? 0;
  if (limit > 0 && totalCents > limit) {
    return `${method.label || "That payment method"} has a transaction limit of ${money(limit)}. Choose another payment method for this order.`;
  }
  return null;
}

/**
 * Buyer-facing one-liner for a method's adjustment, e.g.
 * "Cash App surcharge (3%): +$2.70" or "Venmo discount: -$5.00".
 * Null when the method has no adjustment configured.
 */
export function paymentAdjustmentSummary(
  method: PaymentMethod | null | undefined,
  adjustmentCents: number,
): string | null {
  if (!method) return null;
  const kind = method.adjustment_kind ?? "none";
  if (kind === "none") return null;
  const value = method.adjustment_value ?? 0;
  const label = method.label || "Payment method";
  const signed = `${adjustmentCents >= 0 ? "+" : "-"}${money(Math.abs(adjustmentCents))}`;
  switch (kind) {
    case "surcharge_percent":
      return `${label} surcharge (${value}%): ${signed}`;
    case "surcharge_fixed":
      return `${label} surcharge: ${signed}`;
    case "discount_percent":
      return `${label} discount (${value}%): ${signed}`;
    case "discount_fixed":
      return `${label} discount: ${signed}`;
    default:
      return null;
  }
}

/** Short label for the summary's adjustment row: "Cash App surcharge". */
export function paymentAdjustmentRowLabel(
  method: PaymentMethod | null | undefined,
): string | null {
  if (!method) return null;
  const kind = method.adjustment_kind ?? "none";
  if (kind === "none") return null;
  const label = method.label || "Payment method";
  return kind.startsWith("surcharge") ? `${label} surcharge` : `${label} discount`;
}

/**
 * The best single tier of the sale for a merchandise base: subtotal tiers
 * ("spend X, get Y off") and quantity tiers ("buy N items, get Y off")
 * compete and the greatest benefit wins (the reference product help docs). Percent tiers
 * are taken against the same base the caller chose for the active
 * interaction mode. Returns the discount and a buyer-facing tier label.
 */
function bestSaleTier(
  sale: FormSale,
  baseCents: number,
  totalQuantity: number,
): { discount_cents: number; label: string } | null {
  let best: { discount_cents: number; label: string } | null = null;
  const consider = (
    kind: "percent" | "fixed",
    value: number,
    label: string,
  ) => {
    if (value <= 0) return;
    const d =
      kind === "percent"
        ? Math.floor((baseCents * Math.min(100, value)) / 100)
        : Math.min(value, baseCents);
    if (d > 0 && (!best || d > best.discount_cents)) {
      best = { discount_cents: d, label };
    }
  };
  for (const tier of sale.subtotal_tiers ?? []) {
    if (tier.threshold_cents < 0 || baseCents < tier.threshold_cents) continue;
    const off =
      tier.kind === "percent" ? `${tier.value}% off` : `${money(tier.value)} off`;
    consider(tier.kind, tier.value, `${off} orders over ${money(tier.threshold_cents)}`);
  }
  for (const tier of sale.quantity_tiers ?? []) {
    if (tier.min_quantity < 0 || totalQuantity < tier.min_quantity) continue;
    const off =
      tier.kind === "percent" ? `${tier.value}% off` : `${money(tier.value)} off`;
    consider(tier.kind, tier.value, `${off} ${tier.min_quantity}+ items`);
  }
  return best;
}

/**
 * The one pricing engine, used by the public form for live totals and by the
 * server at submission time (server result is authoritative).
 *
 * Order of operations:
 *  1. Line prices (the catalog layer, all inside unitPriceFor):
 *     a. the variant's SALE price while its sale window is live, else
 *        the variant price; base lines use the product's sale/base
 *        price. An expired variant sale is just the regular price.
 *     b. the product's bulk tiers reprice/discount the unit (best
 *        tier): a fixed unit price (min), or — since round 3 (#33) —
 *        the same discount kinds the variant tiers carry (percent /
 *        $ off each / $ off line total, same math). The product tier
 *        set is the base tier set for every line of the product: a
 *        variant-less line stops here, and a variant with no tiers
 *        of its own is priced by the product tiers alone. Legacy
 *        tiers stored as { min_qty, price_cents } with no kind keep
 *        their fixed-price meaning.
 *     c. the variant's own bulk tiers discount that unit (P1-10):
 *        percent / $ off each reprice the unit; $ off line total is
 *        spread across the line's units, floored per unit. Variant
 *        bulk therefore always applies on top of (never instead of)
 *        the product tier price, and both are catalog promos for the
 *        form-wide sale's interaction rule: "replace" and a winning
 *        "better" sale path reprice lines at list (listUnitPriceFor:
 *        no variant sale, no tiers of either kind), exactly as product
 *        sale prices and product tiers already behaved.
 *     A line naming an unpublished variant is dropped entirely: the
 *     variant is not offered, so it cannot be bought at any price.
 *  2. Promotions: product_percent, buy_x_get_y, bundle (in that order).
 *  3. Form-wide sale tiers, combined with steps 1-2 per the sale's
 *     interaction rule:
 *       stack   - tiers are figured on the post-promo subtotal and added.
 *       better  - the buyer gets whichever path is cheaper: catalog promos
 *                 (steps 1-2) or the sale alone (tiers on list prices).
 *       replace - the sale alone: lines reprice at list, promos ignored.
 *     When the sale path wins (better/replace), lines reprice at list
 *     prices so the order's line totals, discounts, and total reconcile.
 *  4. Coupons (P0-6: up to 5 codes) against the post-sale subtotal,
 *     applied in the order given, each against the running merchandise
 *     remainder (blocked outright when the sale disallows coupons).
 *  5. Shipping added last; the sale's free-shipping threshold zeroes it
 *     when the merchandise total after every discount above reaches the
 *     threshold, then any coupon shipping discounts come off what
 *     remains.
 *  6. The chosen payment method (P0-7): its transaction limit is
 *     checked against the step 1-5 total (over the limit =
 *     payment_error, no adjustment), then its payment adjustment
 *     (surcharge/discount) is figured on that total and added, so the
 *     method's fee is part of the authoritative total the buyer sees.
 */
export function priceOrder(args: {
  products: Product[];
  items: CartItemInput[];
  shippingOption?: ShippingOption | null;
  coupons?: Coupon[];
  couponHistory?: CouponHistory;
  promotions?: Promotion[];
  sale?: FormSale | null;
  paymentMethod?: PaymentMethod | null;
  now?: Date;
}): PriceResult {
  const now = args.now ?? new Date();
  const productMap = new Map(args.products.map((p) => [p.id, p]));
  const lines: PricedLine[] = [];
  const listLines: PricedLine[] = [];
  const promoSummary: string[] = [];

  for (const item of args.items) {
    const product = productMap.get(item.product_id);
    if (!product || item.quantity <= 0) continue;
    // A line naming a variant that exists but is unpublished buys
    // nothing: the variant is not offered (P1-10). A variant id that
    // names nothing at all keeps the historical fallback of pricing
    // the line as the base product.
    const namedVariant = item.variant_id
      ? (product.variants.find((v) => v.id === item.variant_id) ?? null)
      : null;
    if (namedVariant && !variantPublished(namedVariant)) continue;
    const variant = namedVariant;
    const unit = unitPriceFor(product, item.variant_id, item.quantity, now);
    lines.push({
      product_id: product.id,
      product_name: product.name,
      variant_id: variant?.id ?? null,
      variant_name: variant?.name ?? null,
      unit_price_cents: unit,
      quantity: item.quantity,
      line_total_cents: unit * item.quantity,
    });
    const listUnit = listUnitPriceFor(product, item.variant_id);
    listLines.push({
      product_id: product.id,
      product_name: product.name,
      variant_id: variant?.id ?? null,
      variant_name: variant?.name ?? null,
      unit_price_cents: listUnit,
      quantity: item.quantity,
      line_total_cents: listUnit * item.quantity,
    });
  }

  const totalQuantity = lines.reduce((s, l) => s + l.quantity, 0);
  const grossSubtotal = lines.reduce((s, l) => s + l.line_total_cents, 0);
  const listGross = listLines.reduce((s, l) => s + l.line_total_cents, 0);
  let promoDiscount = 0;

  const promos = (args.promotions ?? []).filter((p) => p.is_active);
  const qtyOf = (pid: string) =>
    lines.filter((l) => l.product_id === pid).reduce((s, l) => s + l.quantity, 0);
  const lineFor = (pid: string) => lines.find((l) => l.product_id === pid);
  const excluded = (promo: Promotion, pid: string) =>
    (promo.excluded_product_ids ?? []).includes(pid);

  // product_percent promos
  for (const promo of promos.filter((p) => p.kind === "product_percent")) {
    const pid = promo.config.product_id;
    const percent = promo.config.percent ?? 0;
    if (!pid || percent <= 0 || excluded(promo, pid)) continue;
    const line = lineFor(pid);
    if (!line) continue;
    const d = Math.floor((line.line_total_cents * percent) / 100);
    if (d > 0) {
      promoDiscount += d;
      promoSummary.push(`${promo.name}: -${money(d)}`);
    }
  }

  // buy_x_get_y promos
  for (const promo of promos.filter((p) => p.kind === "buy_x_get_y")) {
    const pid = promo.config.product_id;
    const buy = promo.config.buy_qty ?? 0;
    const get = promo.config.get_qty ?? 0;
    const getPercent = promo.config.get_percent ?? 100;
    if (!pid || buy <= 0 || get <= 0 || excluded(promo, pid)) continue;
    const line = lineFor(pid);
    if (!line) continue;
    const sets = Math.floor(line.quantity / (buy + get));
    const freeUnits = sets * get;
    if (freeUnits > 0) {
      const d = Math.floor(line.unit_price_cents * freeUnits * (getPercent / 100));
      promoDiscount += d;
      promoSummary.push(`${promo.name}: -${money(d)}`);
    }
  }

  // bundle promos: one of each listed product reprices the set to bundle price
  for (const promo of promos.filter((p) => p.kind === "bundle")) {
    const ids = promo.config.product_ids ?? [];
    const bundlePrice = promo.config.bundle_price_cents;
    if (ids.length < 2 || bundlePrice == null) continue;
    if (ids.some((id) => excluded(promo, id))) continue;
    const sets = Math.min(...ids.map((id) => qtyOf(id)));
    if (sets <= 0) continue;
    const setValue = ids.reduce((s, id) => {
      const l = lineFor(id);
      return s + (l ? l.unit_price_cents : 0);
    }, 0);
    const perSetSaving = Math.max(0, setValue - bundlePrice);
    const d = perSetSaving * sets;
    if (d > 0) {
      promoDiscount += d;
      promoSummary.push(`${promo.name}: -${money(d)}`);
    }
  }

  promoDiscount = Math.min(promoDiscount, grossSubtotal);
  const catalogSubtotal = grossSubtotal - promoDiscount;

  // ------------------------------------------------------ form-wide sale
  const sale = args.sale ?? null;
  const saleLive = saleIsLive(sale, now);
  let finalLines = lines;
  let finalPromoDiscount = promoDiscount;
  let finalPromoSummary = promoSummary;
  let saleDiscount = 0;
  let saleTierLabel: string | null = null;
  if (sale && saleLive) {
    const mode = sale.promo_interaction ?? "better";
    if (mode === "stack") {
      const tier = bestSaleTier(sale, catalogSubtotal, totalQuantity);
      if (tier) {
        saleDiscount = tier.discount_cents;
        saleTierLabel = tier.label;
      }
    } else {
      // better / replace: the sale-only path prices lines at list and
      // figures tiers on the list subtotal.
      const tier = bestSaleTier(sale, listGross, totalQuantity);
      const saleOnlyDiscount = tier?.discount_cents ?? 0;
      const saleOnlySubtotal = listGross - saleOnlyDiscount;
      if (mode === "replace" || saleOnlySubtotal < catalogSubtotal) {
        finalLines = listLines;
        finalPromoDiscount = 0;
        finalPromoSummary = [];
        saleDiscount = saleOnlyDiscount;
        saleTierLabel = tier?.label ?? null;
      }
    }
  }
  const subtotal =
    finalLines.reduce((s, l) => s + l.line_total_cents, 0) -
    finalPromoDiscount -
    saleDiscount;

  const saleName = sale && saleLive ? sale.name.trim() || "Sale" : null;
  const saleSummary: string[] = [];
  if (saleDiscount > 0 && saleName) {
    saleSummary.push(
      `${saleName}${saleTierLabel ? ` (${saleTierLabel})` : ""}: -${money(saleDiscount)}`,
    );
  }

  // ------------------------------------------------------------ coupons
  // Coupon engine v2 (P0-6). Codes apply in the order given, each
  // against the running merchandise remainder. Any invalid code fails
  // the whole set (coupon_error, no partial discounts), exactly as the
  // single-code engine behaved. The history-based limits (per-customer,
  // first-order) only run when the caller supplies the buyer's history;
  // the submit route always does, and the RPC re-checks them under lock.
  const couponsIn = (args.coupons ?? []).filter((c): c is Coupon => Boolean(c));
  const history = args.couponHistory;
  interface PendingApp {
    coupon: Coupon;
    merchandise_cents: number;
    shipping_cents: number;
  }
  let pending: PendingApp[] = [];
  let couponError: string | null = null;

  if (couponsIn.length > 0) {
    if (
      couponsIn.length > 1 &&
      couponsIn.some((c) => c.stacking_mode === "exclusive")
    ) {
      couponError = COUPON_FAILURE_MESSAGES.exclusive;
    } else if (sale && saleLive && !sale.allow_coupons) {
      couponError = `That code can't be used during the ${saleName ?? "current sale"}.`;
    } else {
      let runningMerch = subtotal;
      for (const coupon of couponsIn) {
        if (!coupon.is_active) {
          couponError = COUPON_FAILURE_MESSAGES.inactive;
          break;
        }
        if (coupon.expires_at && new Date(coupon.expires_at) < now) {
          couponError = COUPON_FAILURE_MESSAGES.expired;
          break;
        }
        if (coupon.max_uses != null && coupon.uses >= coupon.max_uses) {
          couponError = COUPON_FAILURE_MESSAGES.max_uses;
          break;
        }
        if (
          history &&
          coupon.per_customer_limit != null &&
          (history.buyerUsesByCouponId[coupon.id] ?? 0) >= coupon.per_customer_limit
        ) {
          couponError = perCustomerMessage(coupon.per_customer_limit);
          break;
        }
        if (history && coupon.first_order_only && history.buyerPriorOrders > 0) {
          couponError = COUPON_FAILURE_MESSAGES.first_order;
          break;
        }

        // Scope: the selected-products kinds (and buy X get Y) see only
        // their products' lines; entire-order kinds see every line. The
        // min fields are checked against the same eligible base.
        const scoped =
          coupon.kind === "percent_products" ||
          coupon.kind === "fixed_products" ||
          coupon.kind === "buy_x_get_y";
        const eligibleLines = scoped
          ? finalLines.filter((l) => (coupon.product_ids ?? []).includes(l.product_id))
          : finalLines;
        const eligibleBase = eligibleLines.reduce((s, l) => s + l.line_total_cents, 0);
        const eligibleQty = eligibleLines.reduce((s, l) => s + l.quantity, 0);
        if (scoped && eligibleLines.length === 0) {
          couponError = "That code doesn't apply to any items in your order.";
          break;
        }
        const minBase = scoped ? eligibleBase : subtotal;
        if (coupon.min_subtotal_cents != null && minBase < coupon.min_subtotal_cents) {
          couponError = `That code needs an order of at least ${money(coupon.min_subtotal_cents)}.`;
          break;
        }
        const minQty = scoped ? eligibleQty : totalQuantity;
        if (coupon.min_items != null && minQty < coupon.min_items) {
          couponError = `That code needs at least ${coupon.min_items} eligible items.`;
          break;
        }

        let merch = 0;
        switch (coupon.kind) {
          case "percent":
            merch = Math.floor((runningMerch * Math.min(100, coupon.value)) / 100);
            break;
          case "fixed":
            merch = Math.min(runningMerch, coupon.value);
            break;
          case "percent_products":
            merch = Math.min(
              runningMerch,
              Math.floor((eligibleBase * Math.min(100, coupon.value)) / 100),
            );
            break;
          case "fixed_products":
            merch = Math.min(runningMerch, coupon.value * eligibleQty);
            break;
          case "percent_highest": {
            const maxUnit = finalLines.reduce(
              (m, l) => Math.max(m, l.unit_price_cents),
              0,
            );
            merch = Math.min(
              runningMerch,
              Math.floor((maxUnit * Math.min(100, coupon.value)) / 100),
            );
            break;
          }
          case "buy_x_get_y": {
            const buy = coupon.buy_qty ?? 0;
            const get = coupon.get_qty ?? 0;
            const pct = coupon.get_percent ?? 100;
            if (buy > 0 && get > 0) {
              const byProduct = new Map<string, { qty: number; unit: number }>();
              for (const l of eligibleLines) {
                const cur = byProduct.get(l.product_id) ?? { qty: 0, unit: 0 };
                cur.qty += l.quantity;
                cur.unit = Math.max(cur.unit, l.unit_price_cents);
                byProduct.set(l.product_id, cur);
              }
              let d = 0;
              for (const { qty, unit } of byProduct.values()) {
                const sets = Math.floor(qty / (buy + get));
                d += Math.floor((unit * sets * get * Math.min(100, pct)) / 100);
              }
              merch = Math.min(runningMerch, d);
            }
            break;
          }
        }
        // Per-order cap: trims this coupon's merchandise discount now;
        // its shipping discount below is trimmed against what is left.
        if (coupon.max_discount_cents != null) {
          merch = Math.min(merch, coupon.max_discount_cents);
        }
        merch = Math.max(0, merch);
        pending.push({ coupon, merchandise_cents: merch, shipping_cents: 0 });
        runningMerch -= merch;
      }
      if (couponError) pending = [];
    }
  }

  // Shipping: the sale's free-shipping threshold is figured on the
  // merchandise total after every discount above (promos, sale,
  // coupons); coupon shipping discounts then come off what remains.
  const baseShipping = args.shippingOption ? args.shippingOption.price_cents : 0;
  // Launch-test fix #12: the free-shipping threshold is its own
  // always-on store policy. It used to require the form-wide sale to be
  // live (saleLive), and its only controls sat inside the sale's
  // "active" section, so a seller who wanted free shipping over $150
  // without running a sale could not set it up at all. The threshold
  // now applies whenever it is enabled and met, sale or no sale.
  const offerCents = freeShippingOfferCents(sale);
  const saleFreesShipping = (merchTotal: number) =>
    Boolean(offerCents != null && merchTotal >= offerCents && baseShipping > 0);

  let shipping = baseShipping;
  let freeShippingApplied = false;
  if (!couponError) {
    const merchAfterCoupons =
      subtotal - pending.reduce((s, a) => s + a.merchandise_cents, 0);
    if (saleFreesShipping(merchAfterCoupons)) {
      shipping = 0;
      freeShippingApplied = true;
    }
    let runningShip = shipping;
    for (const app of pending) {
      const c = app.coupon;
      let d = 0;
      if (c.shipping_discount_kind === "free") d = runningShip;
      else if (c.shipping_discount_kind === "percent")
        d = Math.floor((runningShip * Math.min(100, c.shipping_discount_value)) / 100);
      else if (c.shipping_discount_kind === "fixed")
        d = Math.min(runningShip, c.shipping_discount_value);
      if (c.max_discount_cents != null) {
        d = Math.min(d, Math.max(0, c.max_discount_cents - app.merchandise_cents));
      }
      app.shipping_cents = Math.max(0, d);
      runningShip -= app.shipping_cents;
    }
    shipping = runningShip;
    // Lifetime budget: the coupon's total discount (merchandise +
    // shipping) must fit what is left of its budget, else the whole
    // set fails (the RPC re-checks this under lock at submit).
    for (const app of pending) {
      const c = app.coupon;
      if (
        c.discount_budget_cents != null &&
        c.budget_used_cents + app.merchandise_cents + app.shipping_cents >
          c.discount_budget_cents
      ) {
        couponError = COUPON_FAILURE_MESSAGES.budget;
        break;
      }
    }
    if (couponError) {
      pending = [];
      shipping = baseShipping;
      freeShippingApplied = false;
      if (saleFreesShipping(subtotal)) {
        shipping = 0;
        freeShippingApplied = true;
      }
    }
  } else {
    // The coupon set failed before shipping was figured: totals carry
    // no coupon discount, and the sale threshold sees the full subtotal.
    pending = [];
    if (saleFreesShipping(subtotal)) {
      shipping = 0;
      freeShippingApplied = true;
    }
  }
  if (freeShippingApplied) {
    saleSummary.push(saleName ? `${saleName}: free shipping` : "Free shipping");
  }

  const couponDiscount = pending.reduce((s, a) => s + a.merchandise_cents, 0);
  const couponShippingDiscount = pending.reduce((s, a) => s + a.shipping_cents, 0);
  const applications: CouponApplication[] = pending.map((a) => ({
    coupon: a.coupon,
    merchandise_cents: a.merchandise_cents,
    shipping_cents: a.shipping_cents,
    discount_cents: a.merchandise_cents + a.shipping_cents,
  }));
  const merchandise = subtotal - couponDiscount;

  // ---------------------------------------------------- payment method
  // P0-7: an unpublished method is never priced (callers filter their
  // lists too; this is the engine-side guard). The limit refuses the
  // order before any adjustment is figured.
  const method =
    args.paymentMethod && paymentMethodPublished(args.paymentMethod)
      ? args.paymentMethod
      : null;
  const prePaymentTotal = merchandise + shipping;
  const paymentError = paymentLimitError(method, prePaymentTotal);
  const paymentAdjustment = paymentError
    ? 0
    : paymentAdjustmentCents(method, prePaymentTotal);
  const paymentSummary: string[] = [];
  if (!paymentError && paymentAdjustment !== 0) {
    const line = paymentAdjustmentSummary(method, paymentAdjustment);
    if (line) paymentSummary.push(line);
  }

  return {
    lines: finalLines,
    subtotal_cents: subtotal,
    promo_discount_cents: finalPromoDiscount,
    sale_discount_cents: saleDiscount,
    sale_name:
      saleDiscount > 0 || freeShippingApplied ? saleName : null,
    sale_summary: saleSummary,
    coupon_discount_cents: couponDiscount,
    coupon_shipping_discount_cents: couponShippingDiscount,
    coupon_applications: applications,
    coupons: applications.map((a) => a.coupon),
    discount_cents: finalPromoDiscount + saleDiscount + couponDiscount,
    shipping_cents: shipping,
    free_shipping_applied: freeShippingApplied,
    payment_adjustment_cents: paymentAdjustment,
    payment_summary: paymentSummary,
    payment_error: paymentError,
    total_cents: prePaymentTotal + paymentAdjustment,
    total_quantity: totalQuantity,
    promo_summary: finalPromoSummary,
    coupon: applications.length ? applications[0].coupon : null,
    coupon_error: couponError,
  };
}
