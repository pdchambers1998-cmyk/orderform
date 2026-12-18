// Unit tests for the launch-test fix round (LAUNCH-TEST-2026-12-18):
// the crypto TXID confirmation resolution (#29), the composed payment
// labels (#24), the free-shipping threshold decoupling (#12), the
// coupon preview's exact percent math (#13a), and the store-grid
// columns setting (#15).
// Run: node --test lib/launch-fixes.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const {
  methodConfirmation,
  verificationLabelFor,
  paymentMethodDisplayLabel,
  resolveProductDisplay,
  formatMoney,
} = await import("./types.ts");
const { priceOrder } = await import("./pricing.ts");

const method = (patch) => ({
  id: "m1",
  label: "",
  address: "",
  ...patch,
});

// ------------------------------------------------------------- #29 TXID
test("methodConfirmation: a crypto method with no custom label still confirms by hash", () => {
  // The MonoVial case: type crypto, label "Bitcoin", network "Bitcoin",
  // verification_label left empty by the builder's Add method default.
  const btc = method({ type: "crypto", label: "Bitcoin", network: "Bitcoin", verification_label: "" });
  assert.equal(methodConfirmation(btc), "hash");
});

test("verificationLabelFor: hash methods fall back to the default TXID label", () => {
  const btc = method({ type: "crypto", label: "Bitcoin", network: "Bitcoin", verification_label: "" });
  assert.equal(verificationLabelFor(btc), "Transaction hash / TXID");
  const custom = method({ type: "crypto", label: "Bitcoin", verification_label: "  Wallet TXID  " });
  assert.equal(verificationLabelFor(custom), "Wallet TXID");
});

test("verificationLabelFor: screenshot methods without a custom label get no field", () => {
  const cashApp = method({ type: "cash_app", label: "Cash App", verification_label: "" });
  assert.equal(methodConfirmation(cashApp), "screenshot");
  assert.equal(verificationLabelFor(cashApp), "");
  const withLabel = method({ type: "cash_app", label: "Cash App", verification_label: "Cashtag" });
  assert.equal(verificationLabelFor(withLabel), "Cashtag");
});

test("methodConfirmation: an explicit seller choice always wins", () => {
  const forced = method({ type: "crypto", label: "Bitcoin", network: "Bitcoin", confirmation: "screenshot" });
  assert.equal(methodConfirmation(forced), "screenshot");
});

// ------------------------------------------------------------- #24 labels
test("paymentMethodDisplayLabel: no duplicated name/network pieces", () => {
  assert.equal(
    paymentMethodDisplayLabel(method({ type: "crypto", label: "Bitcoin", network: "Bitcoin" })),
    "Bitcoin",
  );
  assert.equal(
    paymentMethodDisplayLabel(method({ type: "cash_app", label: "Cash App" })),
    "Cash App",
  );
  assert.equal(
    paymentMethodDisplayLabel(method({ type: "crypto", label: "USDC", network: "Ethereum" })),
    "USDC (Ethereum)",
  );
  assert.equal(
    paymentMethodDisplayLabel(method({ type: "crypto", label: "USDC (Ethereum)", network: "Ethereum" })),
    "USDC (Ethereum)",
  );
  assert.equal(
    paymentMethodDisplayLabel(method({ type: "venmo", label: "" })),
    "Venmo",
  );
});

// ------------------------------------------------- #12 free shipping
const products = [
  { id: "a", name: "A", price_cents: 10000, variants: [], pricing_tiers: [], is_active: true },
];
const ship = { id: "s1", name: "Standard", price_cents: 800, is_active: true };
const saleWithThreshold = (patch) => ({
  active: false,
  name: "",
  starts_at: null,
  ends_at: null,
  subtotal_tiers: [],
  quantity_tiers: [],
  combine_mode: "stack",
  allow_coupons: true,
  free_shipping_enabled: true,
  free_shipping_threshold_cents: 15000,
  ...patch,
});

test("free shipping: threshold applies with NO active form-wide sale", () => {
  const r = priceOrder({
    products,
    items: [{ product_id: "a", variant_id: null, quantity: 2 }],
    shippingOption: ship,
    sale: saleWithThreshold(),
  });
  assert.equal(r.subtotal_cents, 20000);
  assert.equal(r.free_shipping_applied, true);
  assert.equal(r.shipping_cents, 0);
});

test("free shipping: below the threshold, shipping stands", () => {
  const r = priceOrder({
    products,
    items: [{ product_id: "a", variant_id: null, quantity: 1 }],
    shippingOption: ship,
    sale: saleWithThreshold(),
  });
  assert.equal(r.free_shipping_applied, false);
  assert.equal(r.shipping_cents, 800);
});

test("free shipping: disabled toggle never frees shipping", () => {
  const r = priceOrder({
    products,
    items: [{ product_id: "a", variant_id: null, quantity: 2 }],
    shippingOption: ship,
    sale: saleWithThreshold({ free_shipping_enabled: false }),
  });
  assert.equal(r.free_shipping_applied, false);
  assert.equal(r.shipping_cents, 800);
});

test("free shipping: still applies during a live sale, as before", () => {
  const r = priceOrder({
    products,
    items: [{ product_id: "a", variant_id: null, quantity: 2 }],
    shippingOption: ship,
    sale: saleWithThreshold({ active: true, name: "Launch Sale" }),
  });
  assert.equal(r.free_shipping_applied, true);
  assert.equal(r.shipping_cents, 0);
});

// ------------------------------------------- #13a coupon preview math
test("coupon preview math: 10% off a $76.00 sample cart is exactly -$7.60", () => {
  // The exact scenario from the launch log: 2 x $24 + 1 x $28 = $76,
  // and couponReviewLine in the builder prices its sample cart through
  // this same priceOrder call and formats with formatMoney.
  const sample = [
    { id: "bpc", name: "BPC-157 5 mg", price_cents: 2400, variants: [], pricing_tiers: [], is_active: true },
    { id: "tb", name: "TB-500 5 mg", price_cents: 2800, variants: [], pricing_tiers: [], is_active: true },
  ];
  const coupon = {
    id: "c1", code: "LAUNCH10", kind: "percent", value: 10, product_ids: [],
    shipping_discount_kind: "none", shipping_discount_value: 0,
    uses: 0, budget_used_cents: 0, is_active: true, stacking_mode: "stackable",
  };
  const r = priceOrder({
    products: sample,
    items: [
      { product_id: "bpc", variant_id: null, quantity: 2 },
      { product_id: "tb", variant_id: null, quantity: 1 },
    ],
    coupons: [coupon],
  });
  assert.equal(r.subtotal_cents, 7600);
  assert.equal(r.coupon_discount_cents, 760);
  assert.equal(formatMoney(r.coupon_discount_cents), "$7.60");
});

// ------------------------------------------------------- #15 columns
test("resolveProductDisplay: columns resolves only 1, 2, or 3", () => {
  assert.equal(resolveProductDisplay({ product_display: { columns: 2 } }).columns, 2);
  assert.equal(resolveProductDisplay({ product_display: { columns: 3 } }).columns, 3);
  assert.equal(resolveProductDisplay({ product_display: { columns: 5 } }).columns, null);
  assert.equal(resolveProductDisplay({ product_display: {} }).columns, null);
  assert.equal(resolveProductDisplay(null).columns, null);
});
