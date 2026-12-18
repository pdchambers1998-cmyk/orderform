// Pure geometry for the builder's pointer-based (touch/pen) drag.
//
// Native HTML5 drag-and-drop is mouse-only, so BlocksEditor also runs a
// Pointer Events drag for touch and pen. The state updates on drop are
// shared with the mouse path; only the "where would this land" math
// lives here, extracted so it can be unit-tested without a browser
// (lib/pointer-drag.test.mjs, run with `node --test`).

export interface RowRect {
  top: number;
  height: number;
}

export interface BoxRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Pixels of movement before a press becomes a drag (below this it is a tap). */
export const POINTER_DRAG_THRESHOLD_PX = 8;

export function exceedsDragThreshold(
  startX: number,
  startY: number,
  x: number,
  y: number,
  threshold: number = POINTER_DRAG_THRESHOLD_PX,
): boolean {
  const dx = x - startX;
  const dy = y - startY;
  return dx * dx + dy * dy > threshold * threshold;
}

/**
 * Insertion index for a pointer at clientY over the canvas rows:
 * the first row whose midpoint is below the pointer, or rows.length
 * (append) when the pointer is past every midpoint. This mirrors the
 * mouse path's per-row before/after-by-half rule, including the
 * trailing append zone below the last row.
 */
export function dropIndexForY(rows: readonly RowRect[], clientY: number): number {
  for (let i = 0; i < rows.length; i++) {
    if (clientY < rows[i].top + rows[i].height / 2) return i;
  }
  return rows.length;
}

/**
 * Drop index for an active pointer drag, or null when releasing here
 * should cancel.
 *
 * Palette drags must end over the canvas itself (releasing back over
 * the palette cancels, exactly like releasing a mouse drag outside the
 * canvas). Row-reorder drags start inside the canvas, so they tolerate
 * straying past its edges: above the first row means index 0, below
 * the last means append.
 */
export function pointerDropIndex(args: {
  kind: "palette" | "row";
  clientX: number;
  clientY: number;
  canvas: BoxRect | null;
  rows: readonly RowRect[];
}): number | null {
  const { kind, clientX, clientY, canvas, rows } = args;
  if (kind === "palette") {
    if (!canvas) return null;
    const inside =
      clientX >= canvas.left &&
      clientX <= canvas.right &&
      clientY >= canvas.top &&
      clientY <= canvas.bottom;
    if (!inside) return null;
  }
  return dropIndexForY(rows, clientY);
}
