"use client";

import {
  MERGEABLE_TYPES,
  addPage,
  blockBadge,
  blockDisplayName,
  blockPill,
  builderPages,
  deleteBlock,
  duplicateBlock,
  groupMembers,
  mergeIntoAbove,
  moveBlockToTopOfPage,
  moveBlocks,
  removeFromGroup,
  removePage,
  splitGroup,
} from "@/lib/builder-model";
import type { Block } from "@/lib/types";
import BlockPreview, { type PreviewCtx } from "@/components/builder/BlockPreview";
import type { BuilderDrag } from "@/components/builder/drag";

/**
 * The builder canvas (reference §3-§5): PAGE groupings of EXPANDED
 * cards whose bodies are live previews of the actual form fields.
 * Card headers carry the drag grip, type badge, name, the
 * Required/Optional pill, contextual move controls, Copy, and instant
 * Delete. Mergeable sections carry a "Merge into card above" strip;
 * merged cards render inside one group container with a name field
 * and a Split action, exactly as the public renderers will group them.
 */
export default function BuilderCanvas({
  blocks,
  setBlocks,
  drag,
  selectedId,
  onSelect,
  updateBlock,
  previewCtx,
}: {
  blocks: Block[];
  setBlocks: (b: Block[]) => void;
  drag: BuilderDrag;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  updateBlock: (id: string, patch: Partial<Block>) => void;
  previewCtx: PreviewCtx;
}) {
  const pages = builderPages(blocks);
  const rowList = blocks.filter((b) => b.type !== "page_break");
  const rowPosOf = (b: Block) => rowList.indexOf(b);

  const iconBtn =
    "rounded-md px-1.5 py-1 text-sm text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-30";

  function pillFor(block: Block) {
    const pill = blockPill(block);
    if (!pill) return null;
    if (!pill.toggle)
      return (
        <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600">
          * Required
        </span>
      );
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          updateBlock(block.id, { required: !pill.required });
        }}
        title="Toggle required"
        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
          pill.required
            ? "bg-red-50 text-red-600 hover:bg-red-100"
            : "bg-neutral-100 text-neutral-500 hover:bg-neutral-200"
        }`}
      >
        {pill.required ? "* Required" : "Optional"}
      </button>
    );
  }

  function cardHeader(block: Block, opts: { first: boolean; last: boolean }) {
    return (
      <div className="flex items-center gap-1.5 border-b border-neutral-100 px-3 py-2">
        <span
          draggable
          onDragStart={(e) => drag.gripDragStart(e, block)}
          onDragEnd={drag.gripDragEnd}
          onPointerDown={(e) =>
            drag.onPointerDragStart(e, "row", { id: block.id, label: blockDisplayName(block) })
          }
          {...drag.pointerHandlers}
          onClick={(e) => {
            if (drag.consumeSuppressedClick()) e.stopPropagation();
          }}
          className="cursor-grab touch-none select-none px-0.5 text-neutral-400 [-webkit-touch-callout:none]"
          title="Drag to reorder"
          aria-label="Drag to reorder"
        >
          ⠿
        </span>
        <span className="shrink-0 rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">
          {blockBadge(block)}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
          {blockDisplayName(block)}
          {block.label?.trim() && (
            <span className="ml-2 font-normal text-neutral-500">{block.label.trim()}</span>
          )}
        </span>
        {pillFor(block)}
        {!opts.first && (
          <button
            type="button"
            className={iconBtn}
            title="Move to top"
            onClick={(e) => {
              e.stopPropagation();
              setBlocks(moveBlockToTopOfPage(blocks, block.id));
            }}
          >
            ⤒
          </button>
        )}
        <button
          type="button"
          className={iconBtn}
          title="Move up"
          disabled={opts.first}
          onClick={(e) => {
            e.stopPropagation();
            setBlocks(moveBlocks(blocks, block.id, -1));
          }}
        >
          ↑
        </button>
        <button
          type="button"
          className={iconBtn}
          title="Move down"
          disabled={opts.last}
          onClick={(e) => {
            e.stopPropagation();
            setBlocks(moveBlocks(blocks, block.id, 1));
          }}
        >
          ↓
        </button>
        <button
          type="button"
          className={iconBtn}
          title="Copy"
          onClick={(e) => {
            e.stopPropagation();
            setBlocks(duplicateBlock(blocks, block.id));
          }}
        >
          ⧉
        </button>
        <button
          type="button"
          className={`${iconBtn} hover:bg-red-50 hover:text-red-600`}
          title="Delete"
          onClick={(e) => {
            e.stopPropagation();
            setBlocks(deleteBlock(blocks, block.id));
            if (selectedId === block.id) onSelect(null);
          }}
        >
          ✕
        </button>
      </div>
    );
  }

  function dropLine(rowPos: number) {
    if (drag.dropAt !== rowPos) return null;
    return <div className="my-1 h-0.5 rounded bg-blue-500" aria-hidden />;
  }

  function renderCard(block: Block, pageBlocks: Block[]) {
    const rowPos = rowPosOf(block);
    const idxOnPage = pageBlocks.indexOf(block);
    const first = idxOnPage === 0;
    const last = idxOnPage === pageBlocks.length - 1;
    const prevOnPage = idxOnPage > 0 ? pageBlocks[idxOnPage - 1] : null;
    const canMerge =
      MERGEABLE_TYPES.includes(block.type) && !block.group_id && prevOnPage != null;
    return (
      <div key={block.id}>
        {dropLine(rowPos)}
        <div
          ref={(el) => {
            drag.rowEls.current[rowPos] = el;
          }}
          onDragOver={(e) => drag.rowDragOver(e, rowPos)}
          onClick={() => onSelect(block.id)}
          className={`overflow-hidden rounded-xl border bg-white shadow-sm ${
            selectedId === block.id
              ? "border-emerald-500 ring-1 ring-emerald-500"
              : "border-neutral-200"
          } ${drag.dragSourceId === block.id ? "opacity-50" : ""}`}
        >
          {cardHeader(block, { first, last })}
          <div className="pointer-events-none px-4 py-3">
            <BlockPreview block={block} ctx={previewCtx} />
          </div>
          {canMerge && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setBlocks(mergeIntoAbove(blocks, block.id));
              }}
              className="block w-full bg-sky-50 px-3 py-1.5 text-center text-xs font-medium text-sky-700 hover:bg-sky-100"
            >
              Merge into card above
            </button>
          )}
        </div>
      </div>
    );
  }

  function renderGroup(gid: string, members: Block[], pageBlocks: Block[]) {
    const anchor = members[0];
    const anchorIdx = pageBlocks.indexOf(anchor);
    const lastIdx = pageBlocks.indexOf(members[members.length - 1]);
    return (
      <div key={gid}>
        {dropLine(rowPosOf(anchor))}
        <div
          className={`rounded-xl border-2 bg-sky-50/60 p-2 ${
            drag.groupTarget === gid ? "border-blue-500" : "border-sky-200"
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5 px-1 pb-2">
            <span className="shrink-0 rounded bg-sky-700 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">
              GROUP
            </span>
            <input
              value={anchor.group_name ?? ""}
              onChange={(e) => updateBlock(anchor.id, { group_name: e.target.value })}
              placeholder="Group name (optional)"
              className="min-w-0 flex-1 rounded-md border border-sky-200 bg-white px-2 py-1 text-sm"
            />
            <button
              type="button"
              className={iconBtn}
              title="Move group up"
              disabled={anchorIdx === 0}
              onClick={() => setBlocks(moveBlocks(blocks, anchor.id, -1))}
            >
              ↑
            </button>
            <button
              type="button"
              className={iconBtn}
              title="Move group down"
              disabled={lastIdx === pageBlocks.length - 1}
              onClick={() => setBlocks(moveBlocks(blocks, anchor.id, 1))}
            >
              ↓
            </button>
            <button
              type="button"
              className={iconBtn}
              title="Copy group"
              onClick={() => setBlocks(duplicateBlock(blocks, anchor.id))}
            >
              ⧉
            </button>
            <button
              type="button"
              onClick={() => setBlocks(splitGroup(blocks, gid))}
              className="rounded-md bg-sky-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-800"
            >
              Split
            </button>
          </div>
          <div className="space-y-2">
            {members.map((member) => {
              const rowPos = rowPosOf(member);
              return (
                <div key={member.id}>
                  {member.id !== anchor.id && dropLine(rowPos)}
                  <div
                    ref={(el) => {
                      drag.rowEls.current[rowPos] = el;
                    }}
                    onDragOver={(e) => drag.rowDragOver(e, rowPos)}
                    onClick={() => onSelect(member.id)}
                    className={`overflow-hidden rounded-lg border bg-white ${
                      selectedId === member.id
                        ? "border-emerald-500 ring-1 ring-emerald-500"
                        : "border-sky-100"
                    } ${drag.dragSourceId === member.id ? "opacity-50" : ""}`}
                  >
                    <div className="flex items-center gap-1.5 border-b border-neutral-100 px-3 py-1.5">
                      <span
                        draggable
                        onDragStart={(e) => drag.gripDragStart(e, member)}
                        onDragEnd={drag.gripDragEnd}
                        onPointerDown={(e) =>
                          drag.onPointerDragStart(e, "row", {
                            id: member.id,
                            label: blockDisplayName(member),
                          })
                        }
                        {...drag.pointerHandlers}
                        className="cursor-grab touch-none select-none px-0.5 text-neutral-400 [-webkit-touch-callout:none]"
                        title="Drag to reorder (dragging out ungroups)"
                      >
                        ⠿
                      </span>
                      <span className="shrink-0 rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">
                        {blockBadge(member)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                        {blockDisplayName(member)}
                      </span>
                      <button
                        type="button"
                        className="rounded-md px-1.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50"
                        title="Remove from group"
                        onClick={(e) => {
                          e.stopPropagation();
                          setBlocks(removeFromGroup(blocks, member.id));
                        }}
                      >
                        Remove from group
                      </button>
                      <button
                        type="button"
                        className={`${iconBtn} hover:bg-red-50 hover:text-red-600`}
                        title={member.id === anchor.id ? "Delete this field (also splits the group)" : "Delete"}
                        onClick={(e) => {
                          e.stopPropagation();
                          setBlocks(deleteBlock(blocks, member.id));
                          if (selectedId === member.id) onSelect(null);
                        }}
                      >
                        ✕
                      </button>
                    </div>
                    <div className="pointer-events-none px-4 py-3">
                      <BlockPreview block={member} ctx={previewCtx} grouped />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div
            ref={(el) => {
              if (el) drag.zoneEls.current.set(gid, el);
              else drag.zoneEls.current.delete(gid);
            }}
            onDragOver={(e) => drag.zoneDragOver(e, gid)}
            className={`mt-2 rounded-lg border border-dashed px-3 py-2.5 text-center text-xs font-medium ${
              drag.groupTarget === gid
                ? "border-blue-500 bg-blue-50 text-blue-700"
                : "border-sky-300 text-sky-700"
            }`}
          >
            + Drop a field here to add to this group
          </div>
        </div>
      </div>
    );
  }

  function renderPageUnits(pageBlocks: Block[]) {
    const units: React.ReactNode[] = [];
    let i = 0;
    while (i < pageBlocks.length) {
      const b = pageBlocks[i];
      const gid = b.group_id ?? null;
      if (gid) {
        const members = groupMembers(pageBlocks, gid);
        if (members.length > 1 && members[0].id === b.id) {
          units.push(renderGroup(gid, members, pageBlocks));
          i += members.length;
          continue;
        }
      }
      units.push(renderCard(b, pageBlocks));
      i += 1;
    }
    return units;
  }

  return (
    <div
      ref={drag.canvasRef}
      onDragOver={drag.canvasDragOver}
      onDrop={drag.canvasDrop}
      className="min-h-[300px]"
    >
      <div className="mb-3 text-center">
        <button
          type="button"
          onClick={() => setBlocks(addPage(blocks, -1))}
          className="rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-sm font-medium text-neutral-600 shadow-sm hover:bg-neutral-50"
        >
          + Add Page
        </button>
      </div>
      {pages.map((page, pi) => (
        <div key={pi} className="mb-6">
          <div className="mb-2 flex items-center gap-3 px-1">
            <span className="text-xs font-bold tracking-wider text-neutral-400">
              PAGE {pi + 1}
            </span>
            <span className="h-px flex-1 bg-neutral-200" />
            {pi > 0 && (
              <button
                type="button"
                onClick={() => setBlocks(removePage(blocks, pi))}
                className="text-xs font-medium text-red-600 hover:underline"
                title="Remove this page; its blocks move to the previous page"
              >
                Remove Page
              </button>
            )}
          </div>
          <div className="space-y-3">
            {page.blocks.length === 0 && (
              <p className="rounded-xl border border-dashed border-neutral-300 bg-white/60 px-4 py-6 text-center text-sm text-neutral-500">
                This page is empty. Drag elements here, or click one in the Form Elements panel.
              </p>
            )}
            {renderPageUnits(page.blocks)}
            {pi === pages.length - 1 && drag.dropAt === rowList.length && (
              <div className="my-1 h-0.5 rounded bg-blue-500" aria-hidden />
            )}
          </div>
          <div className="mt-3 text-center">
            <button
              type="button"
              onClick={() => setBlocks(addPage(blocks, pi))}
              className="rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-sm font-medium text-neutral-600 shadow-sm hover:bg-neutral-50"
            >
              + Add Page
            </button>
          </div>
        </div>
      ))}
      {blocks.length === 0 && (
        <p className="rounded-xl border border-dashed border-neutral-300 bg-white/60 px-4 py-8 text-center text-sm text-neutral-500">
          Your booth is empty. Add sections and fields from the Form Elements panel.
        </p>
      )}
      {drag.dragGhost && (
        <div
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white shadow-lg"
          style={{ left: drag.dragGhost.x, top: drag.dragGhost.y - 10 }}
        >
          {drag.dragGhost.label}
        </div>
      )}
    </div>
  );
}
