// Unit tests for the percent-rounding fix (Vial-N-Go fix round,
// 2026-12-18): percent discounts used to FLOOR to the cent everywhere
// (10% of $38.99 showed -$3.89 instead of -$3.90). Every percent in
// the platform now goes through percentOfCents (lib/types.ts), which
// rounds half-up. These tests pin the reported case (3899 @ 10% =
// 390) at the helper, at the coupon engine, and at the other percent
// surfaces (shipping percent, bulk tiers, payment adjustments,
// seller manual discounts).
// Run: node --test lib/percent-rounding.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const { percentOfCents, productTierUnitPrice } = await import("./types.ts");
const { priceOrder, paymentAdjustmentCents } = await import("./pricing.ts");
const { computeSellerDiscountCents } = await import("./order-edit.ts");

// ------------------------------------------------------------ helper
test("percentOfCents: 10% of 3899 is 390, not 389 (the COMEAGAIN case)", () => {
  assert.equal(percentOfCents(3899, 10), 390);
});

test("percentOfCents: exact halves round up, below-half rounds down", () => {
  assert.equal(percentOfCents(1050, 5), 53); // 52.5 -> 53
  assert.equal(percentOfCents(101, 50), 51); // 50.5 -> 51
  assert.equal(percentOfCents(5, 10), 1); // 0.5 -> 1
  assert.equal(percentOfCents(1, 10), 0); // 0.1 -> 0
  assert.equal(percentOfCents(999, 15), 150); // 149.85 -> 150
  assert.equal(percentOfCents(100, 33), 33); // exact
  assert.equal(percentOfCents(7600, 10), 760); // exact, the launch-preview case
  assert.equal(percentOfCents(0, 10), 0);
});

// ------------------------------------------------------ coupon engine
const vial = [
  { id: "sema", name: "Semaglutide 5 mg", price_cents: 3899, variants: [], pricing_tiers: [], is_active: true },
];
const ship799 = { id: "s1", name: "Standard", price_cents: 799, is_active: true };
const coupon = (patch) => ({
  id: "c1",
  code: "COMEAGAIN",
  kind: "percent",
  value: 10,
  product_ids: [],
  shipping_discount_kind: "none",
  shipping_discount_value: 0,
  uses: 0,
  budget_used_cents: 0,
  is_active: true,
  stacking_mode: "stackable",
  ...patch,
});

test("engine: 10% coupon on a $38.99 subtotal discounts $3.90", () => {
  const r = priceOrder({
    products: vial,
    items: [{ product_id: "sema", variant_id: null, quantity: 1 }],
    coupons: [coupon()],
  });
  assert.equal(r.subtotal_cents, 3899);
  assert.equal(r.coupon_discount_cents, 390);
  assert.equal(r.total_cents, 3899 - 390);
});

test("engine: percent_products coupon rounds the same way", () => {
  const r = priceOrder({
    products: vial,
    items: [{ product_id: "sema", variant_id: null, quantity: 1 }],
    coupons: [coupon({ kind: "percent_products", product_ids: ["sema"] })],
  });
  assert.equal(r.coupon_discount_cents, 390);
});

test("engine: percent shipping discount rounds half-up too", () => {
  const r = priceOrder({
    products: vial,
    items: [{ product_id: "sema", variant_id: null, quantity: 1 }],
    shippingOption: ship799,
    coupons: [coupon({ shipping_discount_kind: "percent", shipping_discount_value: 10 })],
  });
  // 10% of 799 = 79.9 -> 80 (floored engine gave 79).
  assert.equal(r.coupon_shipping_discount_cents, 80);
  assert.equal(r.shipping_cents, 799 - 80);
});

// ------------------------------------------------------- other surfaces
test("bulk tiers: a 10% product tier takes 390 off a 3899 unit", () => {
  const p = {
    id: "sema",
    name: "Semaglutide 5 mg",
    price_cents: 3899,
    variants: [],
    pricing_tiers: [{ min_qty: 5, kind: "percent", value: 10 }],
    is_active: true,
  };
  assert.equal(productTierUnitPrice(p, 3899, 5), 3899 - 390);
});

test("payment adjustments: percent discount and surcharge round half-up", () => {
  const disc = { adjustment_kind: "discount_percent", adjustment_value: 10 };
  const sur = { adjustment_kind: "surcharge_percent", adjustment_value: 10 };
  assert.equal(paymentAdjustmentCents(disc, 3899), -390);
  assert.equal(paymentAdjustmentCents(sur, 3899), 390);
});

test("seller manual discount: percent rounds half-up", () => {
  const priced = { subtotal_cents: 3899, discount_cents: 0, total_cents: 3899 };
  assert.equal(computeSellerDiscountCents({ kind: "percent", value: 10 }, priced), 390);
});
