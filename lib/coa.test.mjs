// Unit tests for the variant COA entries (batch + COA file link shown
// on the public product card under the selected variant).
// Run: node --test lib/coa.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const { variantCoas } = await import("./types.ts");

test("variantCoas returns [] when the variant has no coas field", () => {
  assert.deepEqual(variantCoas({ id: "v1", name: "10 MG", price_cents: 100 }), []);
  assert.deepEqual(variantCoas({ id: "v1", name: "10 MG", price_cents: 100, coas: [] }), []);
});

test("variantCoas trims batch and url and drops fully empty entries", () => {
  const v = {
    id: "v1",
    name: "30 MG",
    price_cents: 100,
    coas: [
      { batch: "  AP-GLP3RT-002 ", url: " https://example.com/coa.pdf " },
      { batch: "", url: "" },
      {},
      { batch: "2608200810" },
      { url: "https://example.com/other.pdf" },
    ],
  };
  assert.deepEqual(variantCoas(v), [
    { batch: "AP-GLP3RT-002", url: "https://example.com/coa.pdf", vendor: undefined },
    { batch: "2608200810", url: undefined, vendor: undefined },
    { batch: undefined, url: "https://example.com/other.pdf", vendor: undefined },
  ]);
});

test("variantCoas carries the vendor, trimmed", () => {
  const v = {
    id: "v1",
    name: "10 MG",
    price_cents: 100,
    coas: [{ batch: "202608", vendor: "  NOVA " }],
  };
  assert.deepEqual(variantCoas(v), [
    { batch: "202608", url: undefined, vendor: "NOVA" },
  ]);
});
