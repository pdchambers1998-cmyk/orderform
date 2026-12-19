// Regression tests for the builder collection sync (Vial-N-Go bug,
// 2026-12-18): re-saving a booth inserted a full duplicate copy of
// its products and shipping options on every save (one booth saved
// 4 times ended up with 40 product rows). The sync in
// lib/collection-sync.ts is replace-semantics against a FRESH read
// of the stored ids, and returns the persisted ids so the builder
// can write them back into its drafts. These tests drive the real
// algorithm with an in-memory store.
// Run: node --test lib/collection-sync.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const { syncCollectionRows } = await import("./collection-sync.ts");

const FORM = "form-1";
const toRow = (d, fid, i) => ({ form_id: fid, name: d.name, sort_order: i });
const draftsOf = (names) => names.map((name) => ({ name }));
const TEN = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

function fakeStore() {
  let seq = 0;
  const rows = new Map();
  return {
    rows,
    async listIds(formId) {
      return [...rows.values()].filter((r) => r.form_id === formId).map((r) => r.id);
    },
    async insert(row) {
      const id = `row-${++seq}`;
      rows.set(id, { ...row, id });
      return id;
    },
    async update(id, row) {
      rows.set(id, { ...row, id });
    },
    async remove(ids) {
      for (const id of ids) rows.delete(id);
    },
    names() {
      return [...rows.values()].map((r) => r.name).sort();
    },
  };
}

test("two consecutive saves of the same id-less payload yield a single set", async () => {
  // The exact bug: drafts carry no ids (new rows in the builder), and
  // even if the caller never writes the returned ids back, the second
  // save must REPLACE the first save's rows, not add to them.
  const store = fakeStore();
  const drafts = draftsOf(TEN);
  await syncCollectionRows(store, FORM, drafts, toRow);
  assert.equal(store.rows.size, 10);
  await syncCollectionRows(store, FORM, drafts, toRow);
  assert.equal(store.rows.size, 10);
  await syncCollectionRows(store, FORM, drafts, toRow);
  assert.equal(store.rows.size, 10);
  assert.deepEqual(store.names(), [...TEN].sort());
});

test("with ids written back, re-saves update in place and keep row identity", async () => {
  const store = fakeStore();
  const drafts = draftsOf(TEN);
  const ids1 = await syncCollectionRows(store, FORM, drafts, toRow);
  const withIds = drafts.map((d, i) => ({ ...d, id: ids1[i] }));
  withIds[0] = { ...withIds[0], name: "A-renamed" };
  const ids2 = await syncCollectionRows(store, FORM, withIds, toRow);
  assert.deepEqual(ids2, ids1); // same rows, no churn
  assert.equal(store.rows.size, 10);
  assert.ok(store.names().includes("A-renamed"));
});

test("a stranded burst from a failed save is collected by the next save", async () => {
  // Simulates the old failure mode's leftovers: a full copy of the
  // collection sits in the store under ids the builder has never
  // seen (a save that committed its inserts, then reported failure).
  // One sync with fresh id-less drafts must end with exactly the
  // submitted set.
  const store = fakeStore();
  for (const name of TEN) await store.insert({ form_id: FORM, name, sort_order: 0 });
  assert.equal(store.rows.size, 10);
  await syncCollectionRows(store, FORM, draftsOf(TEN), toRow);
  assert.equal(store.rows.size, 10);
  assert.deepEqual(store.names(), [...TEN].sort());
});

test("rows dropped from the payload are deleted; kept rows are updated", async () => {
  const store = fakeStore();
  const ids = await syncCollectionRows(store, FORM, draftsOf(["A", "B", "C"]), toRow);
  const next = [
    { id: ids[0], name: "A2" },
    { id: ids[2], name: "C" },
  ];
  await syncCollectionRows(store, FORM, next, toRow);
  assert.equal(store.rows.size, 2);
  assert.deepEqual(store.names(), ["A2", "C"]);
});

test("a draft id the store does not hold is inserted fresh, never trusted", async () => {
  const store = fakeStore();
  const ids = await syncCollectionRows(store, FORM, [{ id: "ghost-id", name: "A" }], toRow);
  assert.equal(store.rows.size, 1);
  assert.notEqual(ids[0], "ghost-id");
  assert.equal([...store.rows.values()][0].name, "A");
});

test("an empty payload clears the form's collection (and only that form's)", async () => {
  const store = fakeStore();
  await syncCollectionRows(store, FORM, draftsOf(["A", "B"]), toRow);
  await store.insert({ form_id: "form-2", name: "Other booth", sort_order: 0 });
  await syncCollectionRows(store, FORM, [], toRow);
  assert.equal((await store.listIds(FORM)).length, 0);
  assert.equal((await store.listIds("form-2")).length, 1);
});
