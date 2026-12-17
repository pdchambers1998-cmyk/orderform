"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { downloadCsv, submissionsToCsv } from "@/lib/csv";
import { formatMoney, type EzForm, type Submission, type SubmissionStatus } from "@/lib/types";

const STATUSES: SubmissionStatus[] = ["new", "paid", "shipped", "done", "cancelled"];

export default function SubmissionsTable({
  form,
  initialSubmissions,
}: {
  form: EzForm;
  initialSubmissions: Submission[];
}) {
  const router = useRouter();
  const [submissions, setSubmissions] = useState(initialSubmissions);
  const totalRevenue = submissions
    .filter((s) => s.status !== "cancelled")
    .reduce((sum, s) => sum + s.total_cents, 0);
  const fieldBlocks = form.blocks.filter((b) => b.label);

  async function setStatus(id: string, status: SubmissionStatus) {
    // Goes through /api/orders/status so paid/shipped can email the buyer.
    const prev = submissions;
    setSubmissions((ss) => ss.map((s) => (s.id === id ? { ...s, status } : s)));
    try {
      const res = await fetch("/api/orders/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submission_id: id, status }),
      });
      if (!res.ok) throw new Error("status update failed");
      router.refresh();
    } catch {
      setSubmissions(prev);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Orders: {form.title}</h1>
          <p className="text-sm text-neutral-500">
            {submissions.length} orders · {formatMoney(totalRevenue)} total (excluding cancelled)
          </p>
        </div>
        <button
          onClick={() => downloadCsv(`${form.slug}-orders.csv`, submissionsToCsv(submissions))}
          className="rounded-xl bg-neutral-900 px-4 py-2 font-semibold text-white hover:bg-neutral-700"
        >
          Export CSV
        </button>
      </div>

      {submissions.length === 0 ? (
        <p className="mt-8 rounded-xl bg-white p-6 text-neutral-600 shadow-sm">
          No orders yet. Share your form link: <span className="font-mono">/f/{form.slug}</span>
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {submissions.map((sub) => (
            <li key={sub.id} className="rounded-xl bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">
                    {sub.buyer_name}{" "}
                    <span className="font-normal text-neutral-500">({sub.buyer_contact})</span>
                    {sub.order_number && (
                      <span className="ml-2 rounded bg-neutral-900 px-1.5 py-0.5 align-middle text-[11px] font-bold text-white">
                        #{sub.order_number}
                      </span>
                    )}
                    {sub.buyer_username && (
                      <span className="ml-2 font-normal text-neutral-500">@{sub.buyer_username}</span>
                    )}
                  </p>
                  <p className="text-xs text-neutral-500">
                    {new Date(sub.created_at).toLocaleString()} ·{" "}
                    <Link
                      href={`/dashboard/forms/${form.id}/submissions/${sub.id}`}
                      className="font-medium text-emerald-700 underline"
                    >
                      Order detail
                    </Link>
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold">{formatMoney(sub.total_cents)}</span>
                  <select
                    value={sub.status}
                    onChange={(e) => setStatus(sub.id, e.target.value as SubmissionStatus)}
                    className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {(sub.items ?? []).length > 0 && (
                <ul className="mt-3 space-y-1 text-sm text-neutral-700">
                  {sub.items!.map((item) => (
                    <li key={item.id} className="flex justify-between gap-4">
                      <span>
                        {item.quantity} × {item.product_name}
                        {item.variant_name ? ` (${item.variant_name})` : ""}
                      </span>
                      <span>{formatMoney(item.line_total_cents)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <dl className="mt-3 space-y-0.5 border-t border-neutral-100 pt-2 text-sm text-neutral-600">
                <div className="flex justify-between">
                  <dt>Subtotal</dt>
                  <dd>{formatMoney(sub.subtotal_cents)}</dd>
                </div>
                {sub.discount_cents > 0 && (
                  <div className="flex justify-between">
                    <dt>
                      Discounts{sub.coupon_code ? ` (coupon ${sub.coupon_code})` : ""}
                      {sub.promo_summary ? `: ${sub.promo_summary}` : ""}
                    </dt>
                    <dd>-{formatMoney(sub.discount_cents)}</dd>
                  </div>
                )}
                {sub.shipping_name && (
                  <div className="flex justify-between">
                    <dt>Shipping: {sub.shipping_name}</dt>
                    <dd>{formatMoney(sub.shipping_cents)}</dd>
                  </div>
                )}
              </dl>
              {fieldBlocks.length > 0 && Object.keys(sub.answers ?? {}).length > 0 && (
                <dl className="mt-2 space-y-1 text-sm">
                  {fieldBlocks.map((b) => {
                    const v = sub.answers[b.id];
                    if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) return null;
                    return (
                      <div key={b.id} className="flex gap-2">
                        <dt className="font-medium text-neutral-500">{b.label}:</dt>
                        <dd>{Array.isArray(v) ? v.join(", ") : v}</dd>
                      </div>
                    );
                  })}
                </dl>
              )}
              {sub.buyer_notes && (
                <p className="mt-2 text-sm text-neutral-600">Notes: {sub.buyer_notes}</p>
              )}
              {sub.payment_method && (
                <p className="mt-2 text-sm text-neutral-600">
                  Payment: <span className="font-medium">{sub.payment_method}</span>
                  {sub.payment_verification && (
                    <span className="text-neutral-500"> · {sub.payment_verification}</span>
                  )}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
