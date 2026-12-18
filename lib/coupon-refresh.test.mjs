// Unit tests for the coupon auto-refresh decision (post-rebuild fix,
// Dec 18, 2026): when the cart or shipping changes after codes were
// applied, the applied set is RE-PRICED automatically instead of
// dropping discounts while keeping the chips applied.
// Run: node --test lib/coupon-refresh.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const { resolveCouponRefresh } = await import("./coupons.ts");

const FP_OLD = "fp-old";
const FP_NEW = "fp-new";

function applied(code, discount) {
  return {
    code,
    description: `${code} desc`,
    merchandise_cents: discount,
    shipping_cents: 0,
    discount_cents: discount,
    fingerprint: FP_OLD,
  };
}
function app(code, discount) {
  return {
    code,
    description: `${code} desc`,
    merchandise_cents: discount,
    shipping_cents: 0,
    discount_cents: discount,
  };
}
const ok = (applications, discount_cents) => ({ ok: true, applications, discount_cents });
const fail = (error) => ({ ok: false, error });

test("combined ok: the set is re-priced at the new fingerprint, nothing removed", () => {
  const out = resolveCouponRefresh({
    existing: [applied("DELTA10", 500)],
    combined: ok([app("DELTA10", 800)], 800),
    solo: new Map(),
    survivorsCombined: null,
    fingerprint: FP_NEW,
  });
  assert.equal(out.applied.length, 1);
  assert.equal(out.applied[0].discount_cents, 800);
  assert.equal(out.applied[0].fingerprint, FP_NEW);
  assert.deepEqual(out.removed, []);
  assert.equal(out.message, null);
});

test("a code that no longer validates solo is removed, named, with its reason", () => {
  const out = resolveCouponRefresh({
    existing: [applied("DELTA10", 500), applied("MIN50", 300)],
    combined: fail("Coupon code MIN50 is not valid."),
    solo: new Map([
      ["DELTA10", ok([app("DELTA10", 500)], 500)],
      ["MIN50", fail("This code needs a subtotal of at least $50.00.")],
    ]),
    survivorsCombined: null, // single survivor: solo pricing is the set pricing
    fingerprint: FP_NEW,
  });
  assert.deepEqual(out.applied.map((a) => a.code), ["DELTA10"]);
  assert.equal(out.applied[0].fingerprint, FP_NEW);
  assert.deepEqual(out.removed, [
    { code: "MIN50", reason: "This code needs a subtotal of at least $50.00." },
  ]);
  assert.match(out.message, /MIN50/);
});

test("survivors are re-priced together when more than one survives", () => {
  const out = resolveCouponRefresh({
    existing: [applied("A10", 100), applied("B20", 200), applied("DEAD", 50)],
    combined: fail("Coupon code DEAD is not valid."),
    solo: new Map([
      ["A10", ok([app("A10", 100)], 100)],
      ["B20", ok([app("B20", 200)], 200)],
      ["DEAD", fail("That code has expired.")],
    ]),
    survivorsCombined: ok([app("A10", 90), app("B20", 210)], 300),
    fingerprint: FP_NEW,
  });
  assert.deepEqual(
    out.applied.map((a) => [a.code, a.discount_cents]),
    [
      ["A10", 90],
      ["B20", 210],
    ],
  );
  assert.deepEqual(out.removed, [{ code: "DEAD", reason: "That code has expired." }]);
});

test("interaction-only failure: first code kept at solo pricing, rest removed with the combined reason", () => {
  const out = resolveCouponRefresh({
    existing: [applied("A10", 100), applied("B20", 200)],
    combined: fail("That code can't be combined with other coupon codes."),
    solo: new Map([
      ["A10", ok([app("A10", 100)], 100)],
      ["B20", ok([app("B20", 200)], 200)],
    ]),
    survivorsCombined: fail("That code can't be combined with other coupon codes."),
    fingerprint: FP_NEW,
  });
  assert.deepEqual(out.applied.map((a) => a.code), ["A10"]);
  assert.deepEqual(out.removed, [
    { code: "B20", reason: "That code can't be combined with other coupon codes." },
  ]);
  assert.match(out.message, /B20/);
});

test("every code dead: the applied set empties and all are named", () => {
  const out = resolveCouponRefresh({
    existing: [applied("A10", 100), applied("B20", 200)],
    combined: fail("Codes are not valid."),
    solo: new Map([
      ["A10", fail("That code has expired.")],
      ["B20", fail("That code has reached its usage limit.")],
    ]),
    survivorsCombined: null,
    fingerprint: FP_NEW,
  });
  assert.deepEqual(out.applied, []);
  assert.equal(out.removed.length, 2);
  assert.match(out.message, /A10/);
  assert.match(out.message, /B20/);
});

test("single applied code that stops validating is removed with its reason (no silent zero-discount chip)", () => {
  const out = resolveCouponRefresh({
    existing: [applied("DELTA10", 500)],
    combined: fail("This code needs at least 3 items."),
    solo: new Map([["DELTA10", fail("This code needs at least 3 items.")]]),
    survivorsCombined: null,
    fingerprint: FP_NEW,
  });
  assert.deepEqual(out.applied, []);
  assert.deepEqual(out.removed, [
    { code: "DELTA10", reason: "This code needs at least 3 items." },
  ]);
});
