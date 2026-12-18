"use client";

import { useState } from "react";
import {
  BASIC_FIELD_DEFS,
  LAYOUT_FIELD_DEFS,
  SECTION_DEFS,
} from "@/lib/builder-model";
import type { Block, BlockType } from "@/lib/types";
import type { BuilderDrag } from "@/components/builder/drag";

/**
 * The Form Elements rail (reference §2): SECTIONS and FIELDS tabs with
 * a search box. A section already on the canvas wears an IN USE badge
 * and clicking it opens its properties panel instead of duplicating;
 * an unused section adds at the end of the last page. Fields add on
 * click, and everything drags onto the canvas (HTML5 mouse drag +
 * touch/pen pointer drag via the shared drag hook).
 */
export default function BuilderRail({
  blocks,
  drag,
  onSelectBlock,
  onAddBlock,
}: {
  blocks: Block[];
  drag: BuilderDrag;
  onSelectBlock: (id: string) => void;
  onAddBlock: (type: BlockType) => void;
}) {
  const [tab, setTab] = useState<"sections" | "fields">("sections");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = (name: string) => !q || name.toLowerCase().includes(q);

  const chipCls =
    "flex w-full cursor-grab touch-none select-none [-webkit-touch-callout:none] items-center gap-2.5 rounded-lg border border-neutral-200 bg-white px-3 py-2.5 text-left hover:border-emerald-500";

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm lg:sticky lg:top-24">
      <h2 className="font-semibold">Form Elements</h2>
      <div className="mt-3 flex rounded-lg bg-neutral-100 p-1 text-sm font-medium">
        {(["sections", "fields"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex-1 rounded-md px-3 py-1.5 capitalize ${
              tab === t ? "bg-white shadow-sm" : "text-neutral-500"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search"
        className="mt-3 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
      />

      {tab === "sections" && (
        <div className="mt-3 space-y-2">
          {SECTION_DEFS.filter((s) => matches(s.name)).map((s) => {
            const existing = blocks.find((b) => b.type === s.type);
            return (
              <button
                key={s.type}
                type="button"
                draggable={!existing}
                onDragStart={(e) => drag.chipDragStart(e, s.type)}
                onDragEnd={drag.chipDragEnd}
                onPointerDown={(e) =>
                  !existing &&
                  drag.onPointerDragStart(e, "palette", { type: s.type, label: s.name })
                }
                {...(!existing ? drag.pointerHandlers : {})}
                onClick={() => {
                  if (drag.consumeSuppressedClick()) return;
                  if (existing) onSelectBlock(existing.id);
                  else onAddBlock(s.type);
                }}
                className={`${chipCls} ${existing ? "cursor-pointer" : ""}`}
                title={existing ? "On the form. Click to open its settings." : "Drag onto the form, or click to add"}
              >
                <span className="text-lg leading-none">{s.icon}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.name}</span>
                {existing && (
                  <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-emerald-700">
                    IN USE
                  </span>
                )}
              </button>
            );
          })}
          {SECTION_DEFS.every((s) => !matches(s.name)) && (
            <p className="text-sm text-neutral-500">No sections match.</p>
          )}
        </div>
      )}

      {tab === "fields" && (
        <div className="mt-3 space-y-4">
          {[
            { label: "BASIC", defs: BASIC_FIELD_DEFS },
            { label: "LAYOUT", defs: LAYOUT_FIELD_DEFS },
          ].map((group) => (
            <div key={group.label}>
              <p className="text-xs font-bold tracking-wider text-neutral-400">{group.label}</p>
              <div className="mt-2 space-y-2">
                {group.defs.filter((f) => matches(f.name)).map((f) => (
                  <button
                    key={f.type}
                    type="button"
                    draggable
                    onDragStart={(e) => drag.chipDragStart(e, f.type)}
                    onDragEnd={drag.chipDragEnd}
                    onPointerDown={(e) =>
                      drag.onPointerDragStart(e, "palette", { type: f.type, label: f.name })
                    }
                    {...drag.pointerHandlers}
                    onClick={() => {
                      if (drag.consumeSuppressedClick()) return;
                      onAddBlock(f.type);
                    }}
                    className={chipCls}
                    title="Drag onto the form, or click to add"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{f.name}</span>
                    <span className="shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-neutral-500">
                      {f.badge}
                    </span>
                  </button>
                ))}
                {group.defs.every((f) => !matches(f.name)) && (
                  <p className="text-sm text-neutral-500">No fields match.</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
