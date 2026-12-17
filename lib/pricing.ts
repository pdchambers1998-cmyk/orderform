import {
  listUnitPriceFor,
  saleIsLive,
  unitPriceFor,
  type Coupon,
  type FormSale,
  type Product,
  type Promotion,
  type ShippingOption,
} from "./types";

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
  coupon_discount_cents: number;
  discount_cents: number; // promo + sale + coupon
  shipping_cents: number;
  free_shipping_applied: boolean; // sale threshold zeroed a positive shipping charge
  total_cents: number;
  total_quantity: number;
  promo_summary: string[];
  coupon: Coupon | null;
  coupon_error: string | null;
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * The best single tier of the sale for a merchandise base: subtotal tiers
 * ("spend X, get Y off") and quantity tiers ("buy N items, get Y off")
 * compete and the greatest benefit wins (EZFormz help docs). Percent tiers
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
 *  1. Line prices from variants / sale price / bulk tiers.
 *  2. Promotions: product_percent, buy_x_get_y, bundle (in that order).
 *  3. Form-wide sale tiers, combined with steps 1-2 per the sale's
 *     interaction rule:
 *       stack   - tiers are figured on the post-promo subtotal and added.
 *       better  - the buyer gets whichever path is cheaper: catalog promos
 *                 (steps 1-2) or the sale alone (tiers on list prices).
 *       replace - the sale alone: lines reprice at list, promos ignored.
 *     When the sale path wins (better/replace), lines reprice at list
 *     prices so the order's line totals, discounts, and total reconcile.
 *  4. Coupon against the post-sale subtotal (blocked outright when the
 *     sale disallows coupons).
 *  5. Shipping added last; the sale's free-shipping threshold zeroes it
 *     when the merchandise total after every discount above reaches the
 *     threshold.
 */
export function priceOrder(args: {
  products: Product[];
  items: CartItemInput[];
  shippingOption?: ShippingOption | null;
  coupon?: Coupon | null;
  promotions?: Promotion[];
  sale?: FormSale | null;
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
    const variant = product.variants.find((v) => v.id === item.variant_id) ?? null;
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

  // Coupon
  let couponDiscount = 0;
  let couponError: string | null = null;
  const coupon = args.coupon ?? null;
  if (coupon) {
    if (sale && saleLive && !sale.allow_coupons)
      couponError = `That code can't be used during the ${saleName ?? "current sale"}.`;
    else if (!coupon.is_active) couponError = "That code is no longer active.";
    else if (coupon.expires_at && new Date(coupon.expires_at) < now)
      couponError = "That code has expired.";
    else if (coupon.max_uses != null && coupon.uses >= coupon.max_uses)
      couponError = "That code has reached its usage limit.";
    else if (coupon.min_subtotal_cents != null && subtotal < coupon.min_subtotal_cents)
      couponError = `That code needs an order of at least ${money(coupon.min_subtotal_cents)}.`;
    else if (coupon.kind === "percent")
      couponDiscount = Math.floor((subtotal * Math.min(100, coupon.value)) / 100);
    else couponDiscount = Math.min(subtotal, coupon.value);
    if (couponError) couponDiscount = 0;
  }

  // Shipping, with the sale's free-shipping threshold figured on the
  // merchandise total after every discount above (promos, sale, coupon).
  const merchandise = subtotal - couponDiscount;
  let shipping = args.shippingOption ? args.shippingOption.price_cents : 0;
  let freeShippingApplied = false;
  if (
    sale &&
    saleLive &&
    sale.free_shipping_enabled &&
    sale.free_shipping_threshold_cents != null &&
    sale.free_shipping_threshold_cents >= 0 &&
    merchandise >= sale.free_shipping_threshold_cents &&
    shipping > 0
  ) {
    shipping = 0;
    freeShippingApplied = true;
    if (saleName) saleSummary.push(`${saleName}: free shipping`);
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
    discount_cents: finalPromoDiscount + saleDiscount + couponDiscount,
    shipping_cents: shipping,
    free_shipping_applied: freeShippingApplied,
    total_cents: merchandise + shipping,
    total_quantity: totalQuantity,
    promo_summary: finalPromoSummary,
    coupon: couponError ? null : coupon,
    coupon_error: couponError,
  };
}
