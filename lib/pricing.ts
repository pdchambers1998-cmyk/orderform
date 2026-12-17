import {
  unitPriceFor,
  type Coupon,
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
  subtotal_cents: number; // after product promos, before coupon
  promo_discount_cents: number;
  coupon_discount_cents: number;
  discount_cents: number; // promo + coupon
  shipping_cents: number;
  total_cents: number;
  total_quantity: number;
  promo_summary: string[];
  coupon: Coupon | null;
  coupon_error: string | null;
}

/**
 * The one pricing engine, used by the public form for live totals and by the
 * server at submission time (server result is authoritative).
 *
 * Order of operations:
 *  1. Line prices from variants / sale price / bulk tiers.
 *  2. Promotions: product_percent, buy_x_get_y, bundle (in that order).
 *  3. Coupon against the post-promo subtotal.
 *  4. Shipping added last, never discounted.
 */
export function priceOrder(args: {
  products: Product[];
  items: CartItemInput[];
  shippingOption?: ShippingOption | null;
  coupon?: Coupon | null;
  promotions?: Promotion[];
  now?: Date;
}): PriceResult {
  const now = args.now ?? new Date();
  const productMap = new Map(args.products.map((p) => [p.id, p]));
  const lines: PricedLine[] = [];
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
  }

  const grossSubtotal = lines.reduce((s, l) => s + l.line_total_cents, 0);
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
      promoSummary.push(`${promo.name}: -$${(d / 100).toFixed(2)}`);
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
      promoSummary.push(`${promo.name}: -$${(d / 100).toFixed(2)}`);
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
      promoSummary.push(`${promo.name}: -$${(d / 100).toFixed(2)}`);
    }
  }

  promoDiscount = Math.min(promoDiscount, grossSubtotal);
  const subtotal = grossSubtotal - promoDiscount;

  // Coupon
  let couponDiscount = 0;
  let couponError: string | null = null;
  const coupon = args.coupon ?? null;
  if (coupon) {
    if (!coupon.is_active) couponError = "That code is no longer active.";
    else if (coupon.expires_at && new Date(coupon.expires_at) < now)
      couponError = "That code has expired.";
    else if (coupon.max_uses != null && coupon.uses >= coupon.max_uses)
      couponError = "That code has reached its usage limit.";
    else if (coupon.min_subtotal_cents != null && subtotal < coupon.min_subtotal_cents)
      couponError = `That code needs an order of at least $${(coupon.min_subtotal_cents / 100).toFixed(2)}.`;
    else if (coupon.kind === "percent")
      couponDiscount = Math.floor((subtotal * Math.min(100, coupon.value)) / 100);
    else couponDiscount = Math.min(subtotal, coupon.value);
    if (couponError) couponDiscount = 0;
  }

  const shipping = args.shippingOption ? args.shippingOption.price_cents : 0;
  const totalQuantity = lines.reduce((s, l) => s + l.quantity, 0);

  return {
    lines,
    subtotal_cents: subtotal,
    promo_discount_cents: promoDiscount,
    coupon_discount_cents: couponDiscount,
    discount_cents: promoDiscount + couponDiscount,
    shipping_cents: shipping,
    total_cents: subtotal - couponDiscount + shipping,
    total_quantity: totalQuantity,
    promo_summary: promoSummary,
    coupon: couponError ? null : coupon,
    coupon_error: couponError,
  };
}
