"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PublicShell } from "@/components/PublicShell";
import { readPreviewSnapshot, type PreviewSnapshot } from "@/lib/preview";
import { DEFAULT_THEME } from "@/lib/types";
import type { SoldCounts } from "@/lib/sold-goals";

/**
 * Preview chrome + renderer for /preview/[id] (P0-1).
 *
 * The server page hands us the saved DB state (already auth- and
 * RLS-checked). On mount we look for the builder's snapshot in
 * localStorage: when one exists, is fresh, and was taken against this
 * exact saved state (same updated_at), the preview shows the builder's
 * current state INCLUDING unsaved changes; otherwise it shows the saved
 * version. Either way the form renders through PublicShell with
 * preview=true, so ordering is disabled end to end.
 */
export default function FormPreview({
  fallback,
  soldCounts = null,
}: {
  fallback: PreviewSnapshot;
  /** Sold goal counts for the saved form (null = no goal bars). */
  soldCounts?: SoldCounts | null;
}) {
  const [snapshot, setSnapshot] = useState<PreviewSnapshot | null>(null);
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");

  useEffect(() => {
    const snap = readPreviewSnapshot(fallback.form.id);
    if (snap && snap.base_updated_at === fallback.form.updated_at) {
      setSnapshot(snap);
    }
  }, [fallback.form.id, fallback.form.updated_at]);

  const data = snapshot ?? fallback;
  const theme = { ...DEFAULT_THEME, ...(data.form.theme ?? {}) };
  const backHref = `/dashboard/forms/${data.form.id}`;

  const deviceBtn = (mode: "desktop" | "phone", label: string) => (
    <button
      type="button"
      onClick={() => setDevice(mode)}
      aria-pressed={device === mode}
      className={`rounded-md px-3 py-1.5 text-sm font-medium ${
        device === mode ? "bg-white text-neutral-900" : "text-neutral-300 hover:text-white"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="min-h-screen bg-neutral-300">
      <div className="sticky top-0 z-50 shadow-md">
        <div className="bg-neutral-900 text-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
            <Link
              href={backHref}
              className="rounded-lg border border-neutral-600 px-3 py-1.5 text-sm font-semibold hover:bg-neutral-800"
            >
              ← Back to editor
            </Link>
            <span className="min-w-0 truncate font-semibold">{data.form.title || "Untitled form"}</span>
            <span className="rounded-full bg-neutral-700 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide">
              Preview
            </span>
            <span className="text-xs text-neutral-400">
              {data.form.status === "published" ? "Published form" : "Draft form"}
            </span>
            <div className="ml-auto flex rounded-lg bg-neutral-800 p-0.5">
              {deviceBtn("desktop", "Desktop")}
              {deviceBtn("phone", "Phone")}
            </div>
          </div>
        </div>
        <p className="bg-amber-400 px-4 py-2 text-center text-sm font-medium text-amber-950" role="note">
          Preview only — no order can be submitted here.{" "}
          {snapshot
            ? "You're viewing your latest edits, including unsaved changes. Save the form to make them live, then use the public form link to place a real order."
            : "You're viewing the last saved version. To preview unsaved edits, use the Preview button in the builder."}
        </p>
      </div>

      <div
        className={
          device === "phone"
            ? "mx-auto w-full max-w-[390px] shadow-2xl ring-1 ring-neutral-500"
            : undefined
        }
      >
        <PublicShell
          form={data.form}
          theme={theme}
          products={data.products}
          shippingOptions={data.shipping_options}
          promotions={data.promotions}
          preview
          soldCounts={soldCounts}
        />
      </div>
    </div>
  );
}
