// Unit tests for the Specimen fix round: cardStockCount(), the pure
// logic behind the product cards' prominent inventory chip. The chip
// itself is presentational (components/form-ui.tsx InventoryChip);
// what it shows is decided here. The follow-up block at the end covers
// variantStockSuffix() / variantEffectivelyOutOfStock(): since the
// inventory-display fix, the chip is the ONLY count surface, so the
// picker suffix marks availability (" (Out of Stock)") and never a
// count, while variantEffectivelyOutOfStock() still drives the
// pickers' disabled state under checkout's shared-pool cap.
// Run: node --test lib/specimen-fixes.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const {
  cardStockCount,
  formatMoney,
  variantBasePrice,
  variantEffectivelyOutOfStock,
  variantStockSuffix,
} = await import("./types.ts");

const product = (stock_quantity) => ({ stock_quantity });
const variant = (patch) => ({ id: "v1", name: "10 mg", price_cents: 1000, ...patch });

// ------------------------------------------------------- product pool
test("untracked product stock renders no chip", () => {
  assert.equal(cardStockCount(product(null), null, null), null);
  assert.equal(cardStockCount(product(undefined), null, null), null);
});

test("tracked product stock shows the count", () => {
  assert.equal(cardStockCount(product(33), null, null), 33);
  assert.equal(cardStockCount(product(1), null, null), 1);
});

test("tracked zero is sold out, returned as 0", () => {
  assert.equal(cardStockCount(product(0), null, null), 0);
});

// ---------------------------------------------------------- threshold
test("low-stock threshold hides counts above it, shows at or below", () => {
  assert.equal(cardStockCount(product(33), null, 10), null);
  assert.equal(cardStockCount(product(10), null, 10), 10);
  assert.equal(cardStockCount(product(8), null, 10), 8);
});

test("threshold 0 hides positive counts but never sold out", () => {
  assert.equal(cardStockCount(product(5), null, 0), null);
  assert.equal(cardStockCount(product(0), null, 0), 0);
});

// ------------------------------------------------------- variant pool
test("selected variant's tracked stock shows when the product is untracked", () => {
  assert.equal(cardStockCount(product(null), variant({ stock_quantity: 5 }), null), 5);
});

test("variant and product pools take the tighter of the two", () => {
  assert.equal(cardStockCount(product(10), variant({ stock_quantity: 50 }), null), 10);
  assert.equal(cardStockCount(product(50), variant({ stock_quantity: 7 }), null), 7);
});

test("untracked variant leaves the product pool in charge", () => {
  assert.equal(cardStockCount(product(20), variant({}), null), 20);
  assert.equal(cardStockCount(product(20), variant({ stock_quantity: null }), null), 20);
});

test("unlimited variant leaves the product pool in charge", () => {
  assert.equal(
    cardStockCount(product(20), variant({ stock_quantity: 3, unlimited: true }), null),
    20,
  );
});

test("nothing tracked anywhere renders no chip", () => {
  assert.equal(cardStockCount(product(null), variant({}), null), null);
  assert.equal(cardStockCount(product(null), variant({ unlimited: true }), null), null);
});

test("selected variant sold out reads as sold out even with product stock", () => {
  assert.equal(cardStockCount(product(50), variant({ stock_quantity: 0 }), null), 0);
});

test("threshold applies to the combined pool", () => {
  assert.equal(cardStockCount(product(50), variant({ stock_quantity: 7 }), 10), 7);
  assert.equal(cardStockCount(product(50), variant({ stock_quantity: 7 }), 5), null);
});

// ------------------------------------------- dropdown suffix (follow-up)
// Available quantities live in the picker itself (Peyton's ruling,
// Dec 19, 2026, reversing the Dec 18 chip-only rule): every picker
// option carries its own effective count as " · N available", and an
// out-of-stock marker when it cannot be ordered. Availability still
// follows the shared-pool rule: product stock caps every variant
// (submit pre-checks + set_order_stock_state), so either pool
// running dry marks the variant out of stock.

test("suffix shows the available count for an in-stock variant, whichever pool is tighter", () => {
  // The live Specimen case: Semaglutide 5 MG holds 48, product pool 33.
  // The picker shows 33, the effective count for this selection.
  assert.equal(variantStockSuffix(variant({ stock_quantity: 48 }), null, 33), " · 33 available");
  assert.equal(variantStockSuffix(variant({ stock_quantity: 7 }), null, 50), " · 7 available");
});

test("the picker count matches the card count for the same selection", () => {
  const v = variant({ stock_quantity: 48 });
  assert.equal(cardStockCount(product(33), v, null), 33);
  assert.equal(variantStockSuffix(v, null, 33), " · 33 available");
  const v2 = variant({ stock_quantity: 12 });
  assert.equal(cardStockCount(product(40), v2, null), 12);
  assert.equal(variantStockSuffix(v2, null, 40), " · 12 available");
});

test("suffix reads out of stock when either pool is empty", () => {
  assert.equal(variantStockSuffix(variant({ stock_quantity: 48 }), null, 0), " (Out of Stock)");
  assert.equal(variantStockSuffix(variant({ stock_quantity: 0 }), null, 50), " (Out of Stock)");
});

test("suffix follows whichever pool is tracked, empty only when none is", () => {
  // Variant untracked: the shared product pool is the buyer's pool.
  assert.equal(variantStockSuffix(variant({}), null, 20), " · 20 available");
  assert.equal(variantStockSuffix(variant({ unlimited: true }), null, 20), " · 20 available");
  // Product untracked: the variant pool alone governs.
  assert.equal(variantStockSuffix(variant({ stock_quantity: 48 }), null, null), " · 48 available");
  // Nothing tracked anywhere: no suffix.
  assert.equal(variantStockSuffix(variant({}), null, null), "");
  assert.equal(variantStockSuffix(variant({ unlimited: true }), null, null), "");
});

test("suffix ignores the low-stock threshold entirely", () => {
  // The count renders the same at or below any threshold.
  assert.equal(variantStockSuffix(variant({ stock_quantity: 48 }), 10, 33), " · 33 available");
  assert.equal(variantStockSuffix(variant({ stock_quantity: 48 }), 10, 8), " · 8 available");
  assert.equal(variantStockSuffix(variant({ stock_quantity: 5 }), 0, 5), " · 5 available");
  // Out of stock shows even with a threshold set.
  assert.equal(variantStockSuffix(variant({ stock_quantity: 5 }), 10, 0), " (Out of Stock)");
});

test("suffix without a product pool checks the variant pool alone", () => {
  assert.equal(variantStockSuffix(variant({ stock_quantity: 48 }), null), " · 48 available");
  assert.equal(variantStockSuffix(variant({ stock_quantity: 0 }), null), " (Out of Stock)");
  assert.equal(variantStockSuffix(variant({}), null), "");
});

// The label exactly as the pickers compose it: name, price, suffix.
const pickerLabel = (v, threshold, productStock) =>
  `${v.name} · ${formatMoney(variantBasePrice(v))}${variantStockSuffix(v, threshold, productStock)}`;

test("picker label for an in-stock variant carries its available count", () => {
  const label = pickerLabel(variant({ stock_quantity: 48 }), null, 33);
  assert.equal(label, "10 mg · $10.00 · 33 available");
  // Low stock under a display threshold still shows its count.
  const lowLabel = pickerLabel(variant({ stock_quantity: 3 }), 10, 33);
  assert.equal(lowLabel, "10 mg · $10.00 · 3 available");
});

test("picker label for a sold-out variant is still marked", () => {
  assert.equal(
    pickerLabel(variant({ stock_quantity: 0 }), null, 50),
    "10 mg · $10.00 (Out of Stock)",
  );
  // Shared pool empty marks it too, even with variant stock on hand.
  assert.equal(
    pickerLabel(variant({ stock_quantity: 48 }), null, 0),
    "10 mg · $10.00 (Out of Stock)",
  );
});

test("effectively out of stock folds in the shared pool", () => {
  assert.equal(variantEffectivelyOutOfStock(variant({ stock_quantity: 48 }), 0), true);
  assert.equal(variantEffectivelyOutOfStock(variant({ stock_quantity: 0 }), 50), true);
  assert.equal(variantEffectivelyOutOfStock(variant({}), 0), true);
  assert.equal(variantEffectivelyOutOfStock(variant({ stock_quantity: 48 }), 33), false);
  assert.equal(variantEffectivelyOutOfStock(variant({}), null), false);
  assert.equal(variantEffectivelyOutOfStock(variant({ unlimited: true }), null), false);
});
