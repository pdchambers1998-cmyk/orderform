// Unit tests for the FIXES-ROUND-2 logic (F2, F3, F4, F5, F10a).
// Run: node --test lib/fixes-round-2.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const { resolveCouponApply } = await import("./coupons.ts");
const { paymentStanding } = await import("./payment-verification.ts");
const { agreementMissingRequired, agreementItemAnswerKey } = await import(
  "./types.ts"
);
const { withCalculationAnswers, formatCalculationAnswer } = await import(
  "./calculations.ts"
);
const { withFieldDefaults } = await import("./conditions.ts");

const money = (cents) => `$${(cents / 100).toFixed(2)}`;

// ---------------------------------------------------------------- F3
test("F3: a failed coupon apply leaves the applied coupons untouched", () => {
  const existing = [
    {
      code: "DELTA10",
      description: "10% off",
      merchandise_cents: 1422,
      shipping_cents: 0,
      discount_cents: 1422,
      fingerprint: "fp1",
    },
  ];
  const outcome = resolveCouponApply(
    existing,
    { ok: false, error: "That coupon code is not valid." },
    "fp1",
    money,
  );
  assert.equal(outcome.applied, existing); // same array, not a cleared copy
  assert.equal(outcome.clearInput, false);
  assert.equal(outcome.message, "That coupon code is not valid.");
});

test("F3: a successful apply replaces the set and clears the input", () => {
  const existing = [
    {
      code: "OLD",
      description: "old",
      merchandise_cents: 100,
      shipping_cents: 0,
      discount_cents: 100,
      fingerprint: "fp0",
    },
  ];
  const outcome = resolveCouponApply(
    existing,
    {
      ok: true,
      discount_cents: 500,
      applications: [
        {
          code: "NEW",
          description: "new",
          merchandise_cents: 500,
          shipping_cents: 0,
          discount_cents: 500,
        },
      ],
    },
    "fp1",
    money,
  );
  assert.equal(outcome.applied.length, 1);
  assert.equal(outcome.applied[0].code, "NEW");
  assert.equal(outcome.applied[0].fingerprint, "fp1");
  assert.equal(outcome.clearInput, true);
  assert.equal(outcome.message, "Applied: -$5.00");
});

// ---------------------------------------------------------------- F4
const agreementBlock = {
  id: "agree",
  type: "agreement",
  label: "Demo agreements",
  agreement_items: [
    { id: "terms", text: "I understand this is a demo store.", required: true },
    { id: "age", text: "I am 18 or older.", required: true },
    { id: "news", text: "Email me when the next drop runs." }, // optional opt-in
  ],
};

test("F4: only required agreement items gate; the error set names them", () => {
  // Nothing checked: both required items are missing, the optional
  // marketing opt-in is NOT among them.
  let missing = agreementMissingRequired(agreementBlock, {});
  assert.deepEqual(
    missing.map((i) => i.id),
    ["terms", "age"],
  );
  // Optional item checked, required ones not: still gated on required.
  missing = agreementMissingRequired(agreementBlock, {
    [agreementItemAnswerKey("agree", "news")]: "yes",
  });
  assert.deepEqual(
    missing.map((i) => i.id),
    ["terms", "age"],
  );
  // Required items checked, opt-in left unchecked: free to submit.
  missing = agreementMissingRequired(agreementBlock, {
    [agreementItemAnswerKey("agree", "terms")]: "yes",
    [agreementItemAnswerKey("agree", "age")]: "yes",
  });
  assert.deepEqual(missing, []);
});

test("F4: legacy items with no required flag never gate", () => {
  const legacy = {
    id: "old",
    type: "agreement",
    agreement_items: [{ id: "a", text: "Old-style item." }],
  };
  assert.deepEqual(agreementMissingRequired(legacy, {}), []);
});

// ---------------------------------------------------------------- F2
test("F2: Paid-or-beyond status reads as payment confirmed", () => {
  assert.equal(
    paymentStanding({ proofSubmitted: true, status: "paid" }),
    "confirmed",
  );
  assert.equal(
    paymentStanding({ verification: "abc", status: "shipped" }),
    "confirmed",
  );
  assert.equal(
    paymentStanding({ paymentDue: true, status: "done" }),
    "confirmed",
  );
  // Before the seller acts, the old readings are unchanged.
  assert.equal(paymentStanding({ proofSubmitted: true, status: "new" }), "submitted");
  assert.equal(paymentStanding({ paymentDue: true, status: "new" }), "due_later");
  assert.equal(paymentStanding({ status: "new" }), "unpaid");
  // No status supplied (just-placed confirmation): unchanged behavior.
  assert.equal(paymentStanding({ proofSubmitted: true }), "submitted");
});

// ---------------------------------------------------------------- F5
const sliderBlock = {
  id: "people",
  type: "slider",
  label: "How many people are you feeding?",
  slider_min: 1,
  slider_max: 20,
  slider_step: 1,
  slider_start: 4,
};
const priceBlock = {
  id: "spend",
  type: "price",
  label: "Estimated spend per person",
  default_value: "25",
};
const calcBlock = {
  id: "spread",
  type: "calculation",
  label: "Estimated spread total",
  calculation: {
    operation: "product",
    source_ids: ["people", "spend"],
    display: "currency",
  },
};
const calcBlocks = [sliderBlock, priceBlock, calcBlock];
// The exact pipeline both renderers (display) and the submit route
// (stored answers) now run.
const pipeline = (answers) =>
  withCalculationAnswers(calcBlocks, withFieldDefaults(calcBlocks, answers));

test("F5: defaults alone produce the value the buyer sees (4 x $25 = $100)", () => {
  assert.equal(pipeline({}).spread, "100");
});

test("F5: moving only the slider recomputes from current values (16 x $25 = $400)", () => {
  assert.equal(pipeline({ people: "16" }).spread, "400");
  assert.equal(pipeline({ spend: "10" }).spread, "40");
});

// --------------------------------------------------------------- F10a
test("F10a: a stored calculation answer formats by display mode", () => {
  assert.equal(formatCalculationAnswer(calcBlock, "400"), "$400.00");
  assert.equal(formatCalculationAnswer(calcBlock, ""), "");
});
