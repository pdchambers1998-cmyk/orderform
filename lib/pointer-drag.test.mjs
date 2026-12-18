// Unit tests for the builder pointer-drag geometry.
// Run: node --test lib/pointer-drag.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dropIndexForY,
  exceedsDragThreshold,
  pointerDropIndex,
} from "./pointer-drag.ts";

// Three 40px rows starting at y=100, 146, 192 (6px gaps), canvas
// spanning x 16..374, y 100..280 (rows plus the trailing append zone).
const rows = [
  { top: 100, height: 40 },
  { top: 146, height: 40 },
  { top: 192, height: 40 },
];
const canvas = { left: 16, right: 374, top: 100, bottom: 280 };

test("threshold: taps stay taps, deliberate moves become drags", () => {
  assert.equal(exceedsDragThreshold(50, 50, 53, 54), false);
  assert.equal(exceedsDragThreshold(50, 50, 50, 58), false); // exactly 8px
  assert.equal(exceedsDragThreshold(50, 50, 50, 59), true);
  assert.equal(exceedsDragThreshold(50, 50, 42, 42), true); // diagonal
});

test("dropIndexForY: before/after follows the row midpoint", () => {
  assert.equal(dropIndexForY(rows, 90), 0); // above first row
  assert.equal(dropIndexForY(rows, 119), 0); // top half of row 0
  assert.equal(dropIndexForY(rows, 121), 1); // bottom half of row 0
  assert.equal(dropIndexForY(rows, 165), 1); // top half of row 1
  assert.equal(dropIndexForY(rows, 167), 2); // bottom half of row 1
  assert.equal(dropIndexForY(rows, 240), 3); // below last row: append
  assert.equal(dropIndexForY([], 500), 0); // empty canvas
});

test("palette drag: only over the canvas counts, elsewhere cancels", () => {
  const at = (clientX, clientY) =>
    pointerDropIndex({ kind: "palette", clientX, clientY, canvas, rows });
  assert.equal(at(100, 110), 0);
  assert.equal(at(100, 260), 3); // trailing append zone
  assert.equal(at(100, 60), null); // still over the palette
  assert.equal(at(390, 150), null); // right of the canvas
  assert.equal(at(100, 300), null); // below the canvas
  assert.equal(
    pointerDropIndex({ kind: "palette", clientX: 100, clientY: 110, canvas: null, rows }),
    null,
  );
});

test("row drag: straying past the canvas edges clamps to ends", () => {
  const at = (clientX, clientY) =>
    pointerDropIndex({ kind: "row", clientX, clientY, canvas, rows });
  assert.equal(at(100, 40), 0); // dragged above the canvas
  assert.equal(at(100, 400), 3); // dragged below the canvas
  assert.equal(at(390, 160), 1); // strayed right, still tracks by Y
  assert.equal(at(100, 121), 1);
});
