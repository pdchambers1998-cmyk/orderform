"use client";

import { useEffect, useRef, useState } from "react";
import {
  exceedsDragThreshold,
  pointerDropIndex,
} from "@/lib/pointer-drag";
import {
  groupMembers,
  makeBlock,
  removeFromGroup,
  splitGroup,
} from "@/lib/builder-model";
import { SINGLETON_BLOCKS, type Block, type BlockType } from "@/lib/types";

/**
 * Drag-and-drop for the rebuilt builder canvas (reference §2/§4):
 * rail chips and card grips drag onto/between canvas cards, with BOTH
 * the HTML5 mouse path and the Pointer Events touch/pen path the
 * previous builder shipped (lib/pointer-drag.ts), finishing through
 * one finishDrop() so insert/reorder/group logic exists exactly once.
 *
 * Rows are the non-page_break blocks in flat order; page_break markers
 * are page structure, not rows. dropAt is a gap index into the row
 * list (0..rows.length). Group drop zones are registered elements: a
 * drop landing on one adds the dragged block to that group instead.
 */
export function useBuilderDrag(opts: {
  blocks: Block[];
  setBlocks: (b: Block[]) => void;
  onSelect: (id: string | null) => void;
}) {
  const { blocks, setBlocks, onSelect } = opts;
  const [dropAt, setDropAtState] = useState<number | null>(null);
  const [groupTarget, setGroupTarget] = useState<string | null>(null);
  const [dragGhost, setDragGhost] = useState<{ label: string; x: number; y: number } | null>(null);
  const [dragSourceId, setDragSourceId] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const rowEls = useRef<(HTMLElement | null)[]>([]);
  const zoneEls = useRef(new Map<string, HTMLElement>());
  const paletteType = useRef<BlockType | null>(null);
  const dragId = useRef<string | null>(null);
  const dropAtRef = useRef<number | null>(null);
  const groupTargetRef = useRef<string | null>(null);
  const pointerDrag = useRef<{
    pointerId: number;
    kind: "palette" | "row";
    type: BlockType | null;
    id: string | null;
    label: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    active: boolean;
  } | null>(null);
  const suppressClickUntil = useRef(0);
  const autoScrollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  function setDropAt(at: number | null) {
    dropAtRef.current = at;
    setDropAtState(at);
  }
  function setGroupTargetBoth(gid: string | null) {
    groupTargetRef.current = gid;
    setGroupTarget(gid);
  }
  function stopAutoScroll() {
    if (autoScrollTimer.current != null) {
      clearInterval(autoScrollTimer.current);
      autoScrollTimer.current = null;
    }
  }
  useEffect(() => stopAutoScroll, []);

  function consumeSuppressedClick(): boolean {
    if (Date.now() < suppressClickUntil.current) {
      suppressClickUntil.current = 0;
      return true;
    }
    return false;
  }

  function rows(): Block[] {
    return blocks.filter((b) => b.type !== "page_break");
  }

  function zoneAtPoint(x: number, y: number): string | null {
    for (const [gid, el] of zoneEls.current) {
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return gid;
    }
    return null;
  }

  /** Insert a fresh block of a type at a row gap position. */
  function insertAtRowPos(type: BlockType, rowPos: number, groupId?: string): Block | null {
    if (
      (SINGLETON_BLOCKS as string[]).includes(type) &&
      blocks.some((b) => b.type === type)
    )
      return null;
    const base = makeBlock(type);
    if (groupId) base.group_id = groupId;
    const rs = rows();
    const next = [...blocks];
    if (groupId) {
      const members = groupMembers(blocks, groupId);
      const last = members[members.length - 1];
      next.splice(last ? blocks.indexOf(last) + 1 : blocks.length, 0, base);
    } else if (rowPos >= rs.length) {
      next.push(base);
    } else {
      next.splice(blocks.indexOf(rs[rowPos]), 0, base);
    }
    setBlocks(next);
    onSelect(base.id);
    return base;
  }

  /** Move a unit (one block, or a whole group by its members) to a row gap. */
  function moveUnitToRowPos(unit: Block[], rowPos: number) {
    const rs = rows();
    const unitIds = new Set(unit.map((b) => b.id));
    const rest = blocks.filter((b) => !unitIds.has(b.id));
    const restRows = rs.filter((b) => !unitIds.has(b.id));
    let pos = rowPos;
    const unitRowStart = rs.indexOf(unit[0]);
    if (unitRowStart >= 0 && rowPos > unitRowStart) pos = rowPos - unit.length;
    pos = Math.max(0, Math.min(pos, restRows.length));
    const next = [...rest];
    if (pos >= restRows.length) next.push(...unit);
    else next.splice(rest.indexOf(restRows[pos]), 0, ...unit);
    setBlocks(next);
  }

  /** The drag unit for a block: its whole group when it anchors one. */
  function unitFor(block: Block): Block[] {
    const gid = block.group_id ?? null;
    if (gid && groupMembers(blocks, gid)[0]?.id === block.id)
      return groupMembers(blocks, gid);
    return [block];
  }

  function finishDrop(at: number | null = dropAtRef.current) {
    const gid = groupTargetRef.current;
    const type = paletteType.current;
    const id = dragId.current;
    if (gid) {
      if (type) {
        insertAtRowPos(type, 0, gid);
      } else if (id) {
        const dragged = blocks.find((b) => b.id === id);
        if (dragged && dragged.group_id !== gid) {
          // Leaving another group (or its anchor role) first.
          let base = blocks;
          if (dragged.group_id) {
            base =
              groupMembers(blocks, dragged.group_id)[0]?.id === id
                ? splitGroup(blocks, dragged.group_id)
                : removeFromGroup(blocks, id);
          }
          const members = groupMembers(base, gid);
          const last = members[members.length - 1];
          const moving = base.find((b) => b.id === id)!;
          const rest = base.filter((b) => b.id !== id);
          const next = [...rest];
          next.splice(last ? rest.indexOf(last) + 1 : rest.length, 0, {
            ...moving,
            group_id: gid,
          });
          setBlocks(next);
          onSelect(id);
        }
      }
    } else if (at != null) {
      if (type) {
        insertAtRowPos(type, at);
      } else if (id) {
        const dragged = blocks.find((b) => b.id === id);
        if (dragged) {
          const gidOf = dragged.group_id ?? null;
          const isAnchor =
            gidOf != null && groupMembers(blocks, gidOf)[0]?.id === id;
          if (gidOf && !isAnchor) {
            // A merged member dragged out joins the flat list solo.
            const ungrouped = removeFromGroup(blocks, id);
            const rs = ungrouped.filter((b) => b.type !== "page_break");
            const from = rs.findIndex((b) => b.id === id);
            const rest = ungrouped.filter((b) => b.id !== id);
            const restRows = rs.filter((b) => b.id !== id);
            let pos = at > from ? at - 1 : at;
            pos = Math.max(0, Math.min(pos, restRows.length));
            const next = [...rest];
            if (pos >= restRows.length) next.push(dragged);
            else next.splice(rest.indexOf(restRows[pos]), 0, { ...dragged, group_id: null });
            setBlocks(next);
          } else {
            moveUnitToRowPos(unitFor(dragged), at);
          }
        }
      }
    }
    paletteType.current = null;
    dragId.current = null;
    setDropAt(null);
    setGroupTargetBoth(null);
  }

  // ------------------------------------------------------- HTML5 (mouse)
  function chipDragStart(e: React.DragEvent, type: BlockType) {
    paletteType.current = type;
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("text/plain", type);
  }
  function chipDragEnd() {
    paletteType.current = null;
    setDropAt(null);
    setGroupTargetBoth(null);
  }
  function gripDragStart(e: React.DragEvent, block: Block) {
    dragId.current = block.id;
    setDragSourceId(block.id);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", block.id);
  }
  function gripDragEnd() {
    dragId.current = null;
    setDragSourceId(null);
    setDropAt(null);
    setGroupTargetBoth(null);
  }
  function rowDragOver(e: React.DragEvent, rowPos: number) {
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setGroupTargetBoth(null);
    setDropAt(e.clientY > rect.top + rect.height / 2 ? rowPos + 1 : rowPos);
  }
  function zoneDragOver(e: React.DragEvent, gid: string) {
    e.preventDefault();
    e.stopPropagation();
    setGroupTargetBoth(gid);
  }
  function canvasDragOver(e: React.DragEvent) {
    e.preventDefault();
    if (groupTargetRef.current) return;
    updateDropFromPoint(e.clientX, e.clientY);
  }
  function canvasDrop(e: React.DragEvent) {
    e.preventDefault();
    finishDrop(dropAtRef.current);
    setDragSourceId(null);
  }

  // ------------------------------------------------- pointer (touch/pen)
  function updateDropFromPoint(clientX: number, clientY: number) {
    const gid = zoneAtPoint(clientX, clientY);
    setGroupTargetBoth(gid);
    if (gid) {
      setDropAt(null);
      return;
    }
    const rs = rows();
    const rects = rowEls.current
      .slice(0, rs.length)
      .filter((el): el is HTMLElement => el != null)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, height: r.height };
      });
    const canvasEl = canvasRef.current;
    const cr = canvasEl?.getBoundingClientRect();
    setDropAt(
      pointerDropIndex({
        kind: pointerDrag.current?.kind ?? "palette",
        clientX,
        clientY,
        canvas: cr
          ? { left: cr.left, right: cr.right, top: cr.top, bottom: cr.bottom }
          : null,
        rows: rects,
      }),
    );
  }
  function startAutoScroll() {
    stopAutoScroll();
    autoScrollTimer.current = setInterval(() => {
      const drag = pointerDrag.current;
      if (!drag?.active) return;
      const edge = 72;
      let dy = 0;
      if (drag.lastY < edge) dy = -14;
      else if (drag.lastY > window.innerHeight - edge) dy = 14;
      if (dy !== 0) {
        window.scrollBy(0, dy);
        updateDropFromPoint(drag.lastX, drag.lastY);
        setDragGhost({ label: drag.label, x: drag.lastX, y: drag.lastY });
      }
    }, 50);
  }
  function onPointerDragStart(
    e: React.PointerEvent,
    kind: "palette" | "row",
    dragOpts: { type?: BlockType; id?: string; label: string },
  ) {
    if (e.pointerType === "mouse" || !e.isPrimary || e.button !== 0) return;
    pointerDrag.current = {
      pointerId: e.pointerId,
      kind,
      type: dragOpts.type ?? null,
      id: dragOpts.id ?? null,
      label: dragOpts.label,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      active: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  function onPointerDragMove(e: React.PointerEvent) {
    const drag = pointerDrag.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    if (!drag.active) {
      if (!exceedsDragThreshold(drag.startX, drag.startY, e.clientX, e.clientY)) return;
      drag.active = true;
      if (drag.kind === "palette") paletteType.current = drag.type;
      else {
        dragId.current = drag.id;
        setDragSourceId(drag.id);
      }
      startAutoScroll();
    }
    updateDropFromPoint(e.clientX, e.clientY);
    setDragGhost({ label: drag.label, x: e.clientX, y: e.clientY });
  }
  function endPointerDrag(e: React.PointerEvent, commit: boolean) {
    const drag = pointerDrag.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    pointerDrag.current = null;
    stopAutoScroll();
    setDragGhost(null);
    setDragSourceId(null);
    if (!drag.active) return; // plain tap: let the click through
    suppressClickUntil.current = Date.now() + 500;
    if (commit) finishDrop(dropAtRef.current);
    else finishDrop(null);
  }
  const pointerHandlers = {
    onPointerMove: onPointerDragMove,
    onPointerUp: (e: React.PointerEvent) => endPointerDrag(e, true),
    onPointerCancel: (e: React.PointerEvent) => endPointerDrag(e, false),
    onContextMenu: (e: React.SyntheticEvent) => {
      if (pointerDrag.current) e.preventDefault();
    },
  };

  return {
    canvasRef,
    rowEls,
    zoneEls,
    dropAt,
    groupTarget,
    dragGhost,
    dragSourceId,
    consumeSuppressedClick,
    chipDragStart,
    chipDragEnd,
    gripDragStart,
    gripDragEnd,
    rowDragOver,
    zoneDragOver,
    canvasDragOver,
    canvasDrop,
    onPointerDragStart,
    pointerHandlers,
    insertAtRowPos,
  };
}

export type BuilderDrag = ReturnType<typeof useBuilderDrag>;
