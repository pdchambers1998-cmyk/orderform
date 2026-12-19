// Unit tests for the Specimen fix round: cardStockCount(), the pure
// logic behind the product cards' prominent inventory chip. The chip
// itself is presentational (components/form-ui.tsx InventoryChip);
// what it shows is decided here.
// Run: node --test lib/specimen-fixes.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const { cardStockCount } = await import("./types.ts");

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
