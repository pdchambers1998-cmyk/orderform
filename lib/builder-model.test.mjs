// Unit tests for the builder model (builder-layout rebuild,
// Dec 18, 2026): the Standard template shape, merge-group helpers,
// page helpers, and the customer_info / address config resolvers the
// public renderers share with the builder.
// Run: node --test lib/builder-model.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const {
  makeBlock,
  standardBlocks,
  blankBlocks,
  SECTION_DEFS,
  groupRuns,
  groupMembers,
  mergeIntoAbove,
  splitGroup,
  removeFromGroup,
  deleteBlock,
  duplicateBlock,
  moveBlocks,
  moveBlockToTopOfPage,
  builderPages,
  addPage,
  removePage,
  customerInfoConfig,
  addressFieldRequired,
} = await import("./builder-model.ts");

const types = (blocks) => blocks.map((b) => b.type);

test("Standard template: exactly the six audit blocks, in order, no MOQ/Coupon", () => {
  const blocks = standardBlocks();
  assert.deepEqual(types(blocks), [
    "form_header",
    "products",
    "customer_info",
    "address",
    "payment_instructions",
    "payment_proof",
  ]);
  assert.equal(new Set(blocks.map((b) => b.id)).size, blocks.length);
});

test("blank starting point: header + products only", () => {
  assert.deepEqual(types(blankBlocks()), ["form_header", "products"]);
});

test("rail sections follow the audit order", () => {
  assert.deepEqual(
    SECTION_DEFS.map((s) => s.type),
    [
      "form_header",
      "products",
      "moq_progress",
      "customer_info",
      "address",
      "payment_instructions",
      "payment_proof",
      "coupon",
    ],
  );
});

test("merge into above groups consecutive blocks; split restores them", () => {
  let blocks = [makeBlock("customer_info"), makeBlock("address"), makeBlock("payment_instructions")];
  blocks = mergeIntoAbove(blocks, blocks[1].id);
  const runs = groupRuns(blocks);
  assert.equal(runs.length, 2);
  assert.equal(runs[0].blocks.length, 2);
  assert.ok(runs[0].groupId);
  // Merging a third block into the same group extends the run.
  blocks = mergeIntoAbove(blocks, blocks[2].id);
  assert.equal(groupRuns(blocks)[0].blocks.length, 3);
  const gid = groupRuns(blocks)[0].groupId;
  blocks = splitGroup(blocks, gid);
  assert.ok(blocks.every((b) => !b.group_id));
  assert.equal(groupRuns(blocks).length, 3);
});

test("merge is a no-op for the first block and across a page break", () => {
  const blocks = [makeBlock("form_header"), makeBlock("page_break"), makeBlock("address")];
  assert.equal(mergeIntoAbove(blocks, blocks[0].id), blocks);
  assert.equal(mergeIntoAbove(blocks, blocks[2].id), blocks);
});

test("removing the group anchor promotes the next member and keeps the name", () => {
  let blocks = [makeBlock("customer_info"), makeBlock("address"), makeBlock("payment_proof")];
  blocks = mergeIntoAbove(blocks, blocks[1].id);
  blocks = mergeIntoAbove(blocks, blocks[2].id);
  const gid = blocks[0].group_id;
  blocks = blocks.map((b) => (b.id === blocks[0].id ? { ...b, group_name: "Checkout details" } : b));
  blocks = removeFromGroup(blocks, blocks[0].id);
  const members = groupMembers(blocks, gid);
  assert.equal(members.length, 2);
  assert.equal(members[0].type, "address");
  assert.equal(members[0].group_name, "Checkout details");
});

test("deleting down to one member dissolves the group", () => {
  let blocks = [makeBlock("customer_info"), makeBlock("address")];
  blocks = mergeIntoAbove(blocks, blocks[1].id);
  blocks = deleteBlock(blocks, blocks[0].id);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].group_id, null);
});

test("duplicating a group anchor copies the whole group under a new group id", () => {
  let blocks = [makeBlock("customer_info"), makeBlock("address"), makeBlock("coupon")];
  blocks = mergeIntoAbove(blocks, blocks[1].id);
  const gid = blocks[0].group_id;
  const out = duplicateBlock(blocks, blocks[0].id);
  assert.equal(out.length, 5);
  const copies = out.slice(2, 4);
  assert.deepEqual(types(copies), ["customer_info", "address"]);
  assert.ok(copies[0].group_id && copies[0].group_id !== gid);
  assert.equal(copies[0].group_id, copies[1].group_id);
  assert.equal(out[4].type, "coupon");
});

test("moving a group anchor moves the whole group; page breaks block moves", () => {
  let blocks = [
    makeBlock("form_header"),
    makeBlock("customer_info"),
    makeBlock("address"),
    makeBlock("coupon"),
  ];
  blocks = mergeIntoAbove(blocks, blocks[2].id);
  const moved = moveBlocks(blocks, blocks[1].id, 1);
  assert.deepEqual(types(moved), ["form_header", "coupon", "customer_info", "address"]);

  const paged = [makeBlock("form_header"), makeBlock("page_break"), makeBlock("products")];
  assert.equal(moveBlocks(paged, paged[2].id, -1), paged);
  assert.equal(moveBlocks(paged, paged[0].id, 1), paged);
});

test("move to top of page stays inside its page", () => {
  const blocks = [
    makeBlock("form_header"),
    makeBlock("page_break"),
    makeBlock("products"),
    makeBlock("customer_info"),
  ];
  const out = moveBlockToTopOfPage(blocks, blocks[3].id);
  assert.deepEqual(types(out), ["form_header", "page_break", "customer_info", "products"]);
});

test("pages: add above/below, remove moves blocks to the previous page", () => {
  let blocks = [makeBlock("form_header"), makeBlock("products")];
  assert.equal(builderPages(blocks).length, 1);

  blocks = addPage(blocks, 0);
  assert.equal(builderPages(blocks).length, 2);
  assert.deepEqual(types(builderPages(blocks)[0].blocks), ["form_header", "products"]);

  blocks = addPage(blocks, -1);
  assert.equal(builderPages(blocks).length, 3);
  assert.equal(builderPages(blocks)[0].blocks.length, 0);

  // Removing page 2 (index 1) drops its starting break; the blocks
  // that were on it move to the previous page (index 0).
  blocks = removePage(blocks, 1);
  assert.equal(builderPages(blocks).length, 2);
  assert.deepEqual(types(builderPages(blocks)[0].blocks), ["form_header", "products"]);

  // Page 1 cannot be removed.
  assert.equal(removePage(blocks, 0), blocks);

  const two = [makeBlock("form_header"), makeBlock("page_break"), makeBlock("products")];
  const merged = removePage(two, 1);
  assert.deepEqual(types(merged), ["form_header", "products"]);
});

test("customer info config: legacy blocks default to full name + email + username, required", () => {
  const cfg = customerInfoConfig(makeBlock("customer_info"));
  assert.deepEqual(cfg, {
    required: true,
    showFullName: true,
    showEmail: true,
    confirmEmail: false,
    showDisplayName: false,
    showUsername: true,
  });
  const relaxed = customerInfoConfig({
    ...makeBlock("customer_info"),
    required: false,
    show_email: false,
  });
  assert.equal(relaxed.required, false);
  assert.equal(relaxed.showEmail, false);
});

test("address field requirements: defaults, per-field flags, optional block", () => {
  const block = makeBlock("address");
  assert.equal(addressFieldRequired(block, "line1"), true);
  assert.equal(addressFieldRequired(block, "line2"), false);
  assert.equal(addressFieldRequired(block, "city"), true);
  assert.equal(addressFieldRequired(block, "state"), false);
  assert.equal(addressFieldRequired(block, "postal"), true);
  assert.equal(addressFieldRequired(block, "country"), true);
  const flagged = { ...block, address_required_fields: { line2: true, city: false } };
  assert.equal(addressFieldRequired(flagged, "line2"), true);
  assert.equal(addressFieldRequired(flagged, "city"), false);
  const optional = { ...block, required: false };
  assert.equal(addressFieldRequired(optional, "line1"), false);
  assert.equal(addressFieldRequired(optional, "country"), false);
});
