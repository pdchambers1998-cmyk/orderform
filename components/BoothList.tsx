"use client";

import { useState } from "react";
import Link from "next/link";
import type { BoothForm } from "@/lib/types";

export type BoothListItem = BoothForm & { role: "owner" | "collaborator" };

/**
 * The My Booths list (dashboard home). Client-side so deleting a booth
 * removes its row immediately, with no manual refresh. The Delete
 * action shows only on booths the user OWNS (shared booths cannot be
 * deleted by a collaborator, and the server route enforces the same
 * rule). Deletion takes two steps inline: Delete -> a warning bar that
 * names the booth and spells out what goes with it -> Delete
 * permanently. One click can never delete a booth.
 */
export default function BoothList({
  initialForms,
  counts,
}: {
  initialForms: BoothListItem[];
  counts: Record<string, number>;
}) {
  const [forms, setForms] = useState(initialForms);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function deleteBooth(form: BoothListItem) {
    setBusyId(form.id);
    setErrors((e) => ({ ...e, [form.id]: "" }));
    try {
      const res = await fetch(`/api/forms/${form.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Delete failed.");
      setForms((fs) => fs.filter((f) => f.id !== form.id));
      setConfirmingId(null);
    } catch (err) {
      setErrors((e) => ({
        ...e,
        [form.id]: err instanceof Error ? err.message : "Delete failed.",
      }));
    } finally {
      setBusyId(null);
    }
  }

  if (forms.length === 0) {
    return (
      <p className="mt-8 rounded-xl bg-white p-6 text-neutral-600 shadow-sm">
        No forms yet. Create your first group-buy form and share its link anywhere: Telegram,
        a group chat, a post.
      </p>
    );
  }

  return (
    <ul className="mt-6 space-y-3">
      {forms.map((form) => (
        <li key={form.id} className="rounded-xl bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold">
                {form.title}{" "}
                {form.role === "collaborator" && (
                  <span className="ml-1 rounded bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800">
                    Shared with you
                  </span>
                )}
              </p>
              <p className="text-sm text-neutral-500">
                {`/f/${form.slug} · ${counts[form.id] ?? 0} order${(counts[form.id] ?? 0) === 1 ? "" : "s"} · `}
                <span className={form.status === "published" ? "text-emerald-700" : "text-amber-700"}>
                  {form.status === "published" ? "Published" : "Draft"}
                </span>
              </p>
            </div>
            <div className="flex gap-2 text-sm">
              {form.status === "published" && (
                <Link
                  href={`/f/${form.slug}`}
                  className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium hover:bg-neutral-100"
                >
                  View
                </Link>
              )}
              <Link
                href={`/dashboard/forms/${form.id}/submissions`}
                className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium hover:bg-neutral-100"
              >
                Orders
              </Link>
              <Link
                href={`/dashboard/forms/${form.id}`}
                className="rounded-lg bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-700"
              >
                Edit
              </Link>
              {form.role === "owner" && confirmingId !== form.id && (
                <button
                  type="button"
                  onClick={() => setConfirmingId(form.id)}
                  className="rounded-lg border border-red-200 px-3 py-1.5 font-medium text-red-600 hover:bg-red-50"
                >
                  Delete
                </button>
              )}
            </div>
          </div>
          {form.role === "owner" && confirmingId === form.id && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3">
              <p className="text-sm text-red-900">
                Delete <strong>{form.title}</strong>? Its products, orders, coupons, and
                settings are permanently deleted. This cannot be undone.
              </p>
              {errors[form.id] && (
                <p className="mt-2 text-sm font-medium text-red-700">{errors[form.id]}</p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyId === form.id}
                  onClick={() => void deleteBooth(form)}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {busyId === form.id ? "Deleting…" : "Delete permanently"}
                </button>
                <button
                  type="button"
                  disabled={busyId === form.id}
                  onClick={() => setConfirmingId(null)}
                  className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
