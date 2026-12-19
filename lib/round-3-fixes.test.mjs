// Unit tests for the round-3 launch-test fixes (LAUNCH-TEST-2026-12-18
// items 32-35): product-level bulk tier discount kinds (#33), list
// layout category grouping (#32), and the free-shipping offer
// predicate (#35). #34 is a server-component read path and is covered
// by the writeup, not a unit test.
// Run: node --test lib/round-3-fixes.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const {
  unitPriceFor,
  productTierKind,
  pricingTierLabel,
  groupProductsByCategory,
  freeShippingOfferCents,
} = await import("./types.ts");
const { priceOrder } = await import("./pricing.ts");

const product = (patch) => ({
  id: "p1",
  name: "BPC-157 5 mg",
  price_cents: 2400,
  sale_price_cents: null,
  sale_ends_at: null,
  variants: [],
  pricing_tiers: [],
  is_active: true,
  ...patch,
});

// ------------------------------------------------------------- #33 kinds
test("productTierKind: no kind stored reads as the legacy fixed price", () => {
  assert.equal(productTierKind({ min_qty: 5, price_cents: 2000 }), "fixed_price");
  assert.equal(productTierKind({ min_qty: 5, kind: "percent", value: 10 }), "percent");
});

test("#33: percent tier at product level prices a variant-less product", () => {
  // The MonoVial redesign case: 5+ vials 5% off, 10+ vials 10% off on
  // a $24.00 single-vial product with no variants.
  const p = product({
    pricing_tiers: [
      { min_qty: 5, kind: "percent", value: 5 },
      { min_qty: 10, kind: "percent", value: 10 },
    ],
  });
  assert.equal(unitPriceFor(p, null, 4), 2400); // below the first tier
  assert.equal(unitPriceFor(p, null, 5), 2280); // 2400 - 5%
  assert.equal(unitPriceFor(p, null, 10), 2160); // best tier wins: 2400 - 10%

  const r = priceOrder({
    products: [p],
    items: [{ product_id: "p1", variant_id: null, quantity: 10 }],
  });
  assert.equal(r.lines[0].unit_price_cents, 2160);
  assert.equal(r.lines[0].line_total_cents, 21600);
  assert.equal(r.subtotal_cents, 21600);
});

test("#33: legacy fixed-price tier ({ min_qty, price_cents }, no kind) is unchanged", () => {
  const p = product({ pricing_tiers: [{ min_qty: 5, price_cents: 2000 }] });
  assert.equal(unitPriceFor(p, null, 4), 2400);
  assert.equal(unitPriceFor(p, null, 5), 2000);

  const r = priceOrder({
    products: [p],
    items: [{ product_id: "p1", variant_id: null, quantity: 5 }],
  });
  assert.equal(r.lines[0].unit_price_cents, 2000);
  assert.equal(r.lines[0].line_total_cents, 10000);
});

test("#33: a fixed-price tier never raises the price over a live sale price", () => {
  const p = product({
    sale_price_cents: 1800,
    pricing_tiers: [{ min_qty: 5, price_cents: 2000 }],
  });
  assert.equal(unitPriceFor(p, null, 5), 1800); // Math.min semantics, as before
});

test("#33: fixed_each and fixed_total product tiers mirror the variant math", () => {
  const each = product({
    pricing_tiers: [{ min_qty: 5, kind: "fixed_each", value: 200 }],
  });
  assert.equal(unitPriceFor(each, null, 5), 2200);

  const total = product({
    pricing_tiers: [{ min_qty: 5, kind: "fixed_total", value: 1000 }],
  });
  // $10 off the line spread over 5 units = $2.00 off each unit, and
  // unit x quantity still equals the discounted line total exactly.
  assert.equal(unitPriceFor(total, null, 5), 2200);
  const r = priceOrder({
    products: [total],
    items: [{ product_id: "p1", variant_id: null, quantity: 5 }],
  });
  assert.equal(r.lines[0].line_total_cents, 5 * 2400 - 1000);
});

test("#33: product tiers are the base set for variant lines; variant tiers stack on top", () => {
  const base = product({
    pricing_tiers: [{ min_qty: 5, kind: "percent", value: 10 }],
    variants: [{ id: "v1", name: "10 mg", price_cents: 6800 }],
  });
  // Variant with NO tiers of its own: the product tier alone applies.
  assert.equal(unitPriceFor(base, "v1", 5), 6120);

  const stacked = product({
    pricing_tiers: [{ min_qty: 5, kind: "percent", value: 10 }],
    variants: [
      {
        id: "v1",
        name: "10 mg",
        price_cents: 6800,
        bulk_tiers: [{ min_qty: 5, kind: "percent", value: 10 }],
      },
    ],
  });
  // Product tier first (6800 -> 6120), then the variant's own tier.
  assert.equal(unitPriceFor(stacked, "v1", 5), 5508);
});

test("#33: pricingTierLabel renders every kind (and the legacy shape)", () => {
  assert.equal(pricingTierLabel({ min_qty: 5, price_cents: 2200 }), "5+ at $22.00 each");
  assert.equal(pricingTierLabel({ min_qty: 5, kind: "percent", value: 10 }), "5+ at 10% off");
  assert.equal(pricingTierLabel({ min_qty: 5, kind: "fixed_each", value: 200 }), "5+ at $2.00 off each");
  assert.equal(pricingTierLabel({ min_qty: 5, kind: "fixed_total", value: 1000 }), "5+ at $10.00 off the line");
});

// ------------------------------------------------- #32 category groups
const cat = (name, category) => ({ name, category });

test("#32: groups follow first-appearance order, uncategorized last", () => {
  const groups = groupProductsByCategory([
    cat("BPC-157", "Recovery & Repair"),
    cat("CJC-1295", "GH Axis"),
    cat("TB-500", "Recovery & Repair"),
    cat("BAC Water", null),
    cat("NAD+", "Longevity"),
    cat("Ipamorelin", "GH Axis"),
  ]);
  assert.deepEqual(
    groups.map((g) => g.category),
    ["Recovery & Repair", "GH Axis", "Longevity", null],
  );
  assert.deepEqual(
    groups[0].products.map((p) => p.name),
    ["BPC-157", "TB-500"], // in-group order is the product list order
  );
  assert.equal(groups[0].heading, "Recovery & Repair");
  // Mixed catalog: the uncategorized tail is labeled so it cannot be
  // mistaken for the last real category.
  assert.equal(groups[3].heading, "Other");
});

test("#32: a catalog with no categories is one headless group (pre-grouping behavior)", () => {
  const groups = groupProductsByCategory([cat("A", null), cat("B", ""), cat("C", "  ")]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].category, null);
  assert.equal(groups[0].heading, null);
  assert.equal(groups[0].products.length, 3);
});

test("#32: a fully categorized catalog has no Other group", () => {
  const groups = groupProductsByCategory([cat("A", "X"), cat("B", "Y")]);
  assert.deepEqual(
    groups.map((g) => g.heading),
    ["X", "Y"],
  );
});

// --------------------------------------------------- #35 offer predicate
test("#35: the free-shipping offer exists only when enabled with a threshold", () => {
  assert.equal(
    freeShippingOfferCents({ free_shipping_enabled: true, free_shipping_threshold_cents: 15000 }),
    15000,
  );
  assert.equal(
    freeShippingOfferCents({ free_shipping_enabled: false, free_shipping_threshold_cents: 15000 }),
    null,
  );
  assert.equal(
    freeShippingOfferCents({ free_shipping_enabled: true, free_shipping_threshold_cents: null }),
    null,
  );
  assert.equal(freeShippingOfferCents(null), null);
  assert.equal(freeShippingOfferCents(undefined), null);
});
