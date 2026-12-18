"use client";

import type { SaveIssueGroup } from "@/lib/save-validation";

/**
 * Save-state UI for the form builder (P0-2, BACKEND-PARITY.md), matching
 * the reference builder header (audit 2026-12-17 §3): an orange
 * "● Unsaved changes" pill when dirty, a green "✓ Saved" pill when clean,
 * and the standing clarifier that nothing is stored until the seller
 * clicks Save (there is no autosave).
 */

export type SavePillState = "saving" | "dirty" | "saved";

const SAVE_CLARIFIER = "Changes are saved only when you click Save changes.";

export function SaveStatePill({ state }: { state: SavePillState }) {
  if (state === "saving") {
    return (
      <span
        title={SAVE_CLARIFIER}
        className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-800"
      >
        <span aria-hidden className="animate-pulse">
          ●
        </span>
        Saving…
      </span>
    );
  }
  if (state === "dirty") {
    return (
      <span
        title={SAVE_CLARIFIER}
        className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-800"
      >
        <span aria-hidden>●</span>
        Unsaved changes
      </span>
    );
  }
  return (
    <span
      title={SAVE_CLARIFIER}
      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800"
    >
      <span aria-hidden>✓</span>
      Saved
    </span>
  );
}

/**
 * The blocked-save alert area: one group per problem area with the
 * specific messages and a jump link to the offending builder section
 * (the reference product shows the same style of inline alert under a "Review ..."
 * heading; ours also names the section so the seller can go straight
 * to it).
 */
export function SaveIssuesAlert({
  groups,
  onJump,
}: {
  groups: SaveIssueGroup[];
  onJump: (anchor: string) => void;
}) {
  if (!groups.length) return null;
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <p className="font-semibold">This form can&apos;t be saved yet.</p>
      <div className="mt-2 space-y-3">
        {groups.map((g) => (
          <div key={g.id}>
            <p className="font-medium">{g.heading}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {g.messages.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => onJump(g.anchor)}
              className="mt-1 font-medium text-red-700 underline"
            >
              Go to that section
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
