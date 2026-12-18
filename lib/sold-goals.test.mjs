// Unit tests for per-product Sold goals (builder rebuild gap closure,
// Dec 18, 2026): goal extraction from product rows, the clamped
// progress math the public bars render, RPC row parsing, and the
// fetch helper's degrade-to-null contract.
// Run: node --test lib/sold-goals.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const { productSoldGoal, goalProducts, soldGoalProgress, parseSoldCounts, fetchSoldCounts } =
  await import("./sold-goals.ts");

const product = (patch) => ({ id: "p1", name: "Widget", sold_goal: null, ...patch });

test("productSoldGoal: null, absent, and non-positive goals are no goal", () => {
  assert.equal(productSoldGoal(product({ sold_goal: null })), null);
  assert.equal(productSoldGoal(product({ sold_goal: undefined })), null);
  assert.equal(productSoldGoal(product({ sold_goal: 0 })), null);
  assert.equal(productSoldGoal(product({ sold_goal: -5 })), null);
  assert.equal(productSoldGoal(product({ sold_goal: Number.NaN })), null);
});

test("productSoldGoal: a positive goal comes back floored to whole units", () => {
  assert.equal(productSoldGoal(product({ sold_goal: 100 })), 100);
  assert.equal(productSoldGoal(product({ sold_goal: 10.9 })), 10);
});

test("goalProducts: keeps only goal products, in order", () => {
  const list = [
    product({ id: "a", sold_goal: null }),
    product({ id: "b", sold_goal: 10 }),
    product({ id: "c", sold_goal: 0 }),
    product({ id: "d", sold_goal: 5 }),
  ];
  assert.deepEqual(
    goalProducts(list).map((p) => p.id),
    ["b", "d"],
  );
});

test("soldGoalProgress: empty, partial, and exact progress", () => {
  assert.deepEqual(soldGoalProgress(0, 100), {
    sold: 0,
    goal: 100,
    pct: 0,
    met: false,
    remaining: 100,
  });
  assert.deepEqual(soldGoalProgress(25, 100), {
    sold: 25,
    goal: 100,
    pct: 25,
    met: false,
    remaining: 75,
  });
  assert.deepEqual(soldGoalProgress(100, 100), {
    sold: 100,
    goal: 100,
    pct: 100,
    met: true,
    remaining: 0,
  });
});

test("soldGoalProgress: overselling clamps the bar at 100% but keeps the true count", () => {
  const p = soldGoalProgress(150, 100);
  assert.equal(p.sold, 150);
  assert.equal(p.pct, 100);
  assert.equal(p.met, true);
  assert.equal(p.remaining, 0);
});

test("soldGoalProgress: junk sold values floor at 0 and fractional units floor", () => {
  assert.equal(soldGoalProgress(-3, 50).sold, 0);
  assert.equal(soldGoalProgress(undefined, 50).sold, 0);
  assert.equal(soldGoalProgress(null, 50).sold, 0);
  assert.equal(soldGoalProgress(7.8, 50).sold, 7);
});

test("parseSoldCounts: numeric and string quantities both parse", () => {
  assert.deepEqual(
    parseSoldCounts([
      { product_id: "a", sold_quantity: 12 },
      { product_id: "b", sold_quantity: "7" },
    ]),
    { a: 12, b: 7 },
  );
});

test("parseSoldCounts: malformed rows are skipped, junk input is an empty map", () => {
  assert.deepEqual(
    parseSoldCounts([
      { sold_quantity: 3 },
      { product_id: "", sold_quantity: 3 },
      { product_id: "a", sold_quantity: "lots" },
      null,
      "row",
      { product_id: "b", sold_quantity: 2.9 },
    ]),
    { b: 2 },
  );
  assert.deepEqual(parseSoldCounts(null), {});
  assert.deepEqual(parseSoldCounts(undefined), {});
  assert.deepEqual(parseSoldCounts({ product_id: "a" }), {});
});

test("parseSoldCounts: negative quantities clamp to 0", () => {
  assert.deepEqual(parseSoldCounts([{ product_id: "a", sold_quantity: -4 }]), { a: 0 });
});

test("fetchSoldCounts: calls the RPC once with the form id and parses rows", async () => {
  const calls = [];
  const client = {
    rpc: async (fn, args) => {
      calls.push([fn, args]);
      return { data: [{ product_id: "a", sold_quantity: "3" }], error: null };
    },
  };
  assert.deepEqual(await fetchSoldCounts(client, "form-1"), { a: 3 });
  assert.deepEqual(calls, [["product_sold_counts", { p_form_id: "form-1" }]]);
});

test("fetchSoldCounts: an RPC error (migration not run) degrades to null", async () => {
  const client = {
    rpc: async () => ({ data: null, error: { message: "function does not exist" } }),
  };
  assert.equal(await fetchSoldCounts(client, "form-1"), null);
});

test("fetchSoldCounts: a throwing client degrades to null", async () => {
  const client = {
    rpc: async () => {
      throw new Error("network down");
    },
  };
  assert.equal(await fetchSoldCounts(client, "form-1"), null);
});
