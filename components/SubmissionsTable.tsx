"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { downloadCsv, submissionsToCsv } from "@/lib/csv";
import {
  describeSellerDiscount,
  parseOrderAdjustments,
} from "@/lib/order-edit";
import { pollResultsForForm } from "@/lib/polls";
import { formatCalculationAnswer } from "@/lib/calculations";
import {
  agreementItemAnswerKey,
  couponDisplayLabel,
  formatMoney,
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABELS,
  type BoothForm,
  type Submission,
  type SubmissionStatus,
} from "@/lib/types";

export default function SubmissionsTable({
  form,
  initialSubmissions,
}: {
  form: BoothForm;
  initialSubmissions: Submission[];
}) {
  const router = useRouter();
  const [submissions, setSubmissions] = useState(initialSubmissions);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<SubmissionStatus | "all">("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState<SubmissionStatus>("paid");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const totalRevenue = submissions
    .filter((s) => s.status !== "cancelled")
    .reduce((sum, s) => sum + s.total_cents, 0);
  const fieldBlocks = form.blocks.filter((b) => b.label);
  // Poll aggregates (tranche 2): per-option counts over non-cancelled
  // orders. An OrderForm design choice: the reference audit could not
  // verify an aggregate display (the audited account had no orders).
  const pollResults = pollResultsForForm(form.blocks, submissions);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return submissions.filter((s) => {
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        s.buyer_name,
        s.buyer_contact,
        s.buyer_username ? `@${s.buyer_username}` : "",
        s.buyer_username ?? "",
        s.order_number ?? "",
        s.order_number ? `#${s.order_number}` : "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [submissions, query, statusFilter]);

  const filtering = query.trim() !== "" || statusFilter !== "all";
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((s) => selected.has(s.id));

  async function setStatus(id: string, status: SubmissionStatus) {
    // Goes through /api/orders/status so stock transitions and buyer
    // emails match the order detail page exactly.
    const prev = submissions;
    setActionMsg(null);
    setSubmissions((ss) => ss.map((s) => (s.id === id ? { ...s, status } : s)));
    try {
      const res = await fetch("/api/orders/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submission_id: id, status }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Status update failed.");
      }
      router.refresh();
    } catch (err) {
      setSubmissions(prev);
      setActionMsg(err instanceof Error ? err.message : "Status update failed.");
    }
  }

  function toggleSelected(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleSelectAllFiltered(checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const s of filtered) {
        if (checked) next.add(s.id);
        else next.delete(s.id);
      }
      return next;
    });
  }

  async function applyBulkStatus() {
    const ids = submissions.filter((s) => selected.has(s.id)).map((s) => s.id);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setActionMsg(null);
    try {
      const res = await fetch("/api/orders/bulk-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submission_ids: ids, status: bulkStatus }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        updated?: string[];
        skipped?: { id: string; order_number: string | null; error: string }[];
      };
      if (!res.ok) throw new Error(data.error ?? "Bulk update failed.");
      const updated = new Set(data.updated ?? []);
      const skipped = data.skipped ?? [];
      setSubmissions((ss) =>
        ss.map((s) => (updated.has(s.id) ? { ...s, status: bulkStatus } : s)),
      );
      setSelected(new Set(skipped.map((s) => s.id)));
      const parts = [`${updated.size} order${updated.size === 1 ? "" : "s"} updated.`];
      for (const s of skipped) {
        parts.push(
          `Skipped ${s.order_number ? `#${s.order_number}` : "an order"}: ${s.error}`,
        );
      }
      setActionMsg(parts.join(" "));
      router.refresh();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "Bulk update failed.");
    } finally {
      setBulkBusy(false);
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

      {pollResults.length > 0 && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {pollResults.map((r) => (
            <section key={r.block.id} className="rounded-xl bg-white p-4 shadow-sm">
              <h2 className="font-semibold">{r.block.label || "Poll"}</h2>
              <p className="text-xs text-neutral-500">
                {r.total} response{r.total === 1 ? "" : "s"} (cancelled orders excluded)
              </p>
              <ul className="mt-3 space-y-2">
                {r.counts.map((c) => {
                  const pct = r.total > 0 ? Math.round((c.count / r.total) * 100) : 0;
                  return (
                    <li key={c.option}>
                      <div className="flex justify-between text-sm">
                        <span>{c.option}</span>
                        <span className="font-medium">
                          {c.count} · {pct}%
                        </span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-neutral-100">
                        <div className="h-full bg-emerald-600" style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {submissions.length === 0 ? (
        <p className="mt-8 rounded-xl bg-white p-6 text-neutral-600 shadow-sm">
          No orders yet. Share your form link: <span className="font-mono">/f/{form.slug}</span>
        </p>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search orders by buyer, email, username, or order #"
              aria-label="Search orders"
              className="w-full max-w-sm rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as SubmissionStatus | "all")}
              aria-label="Filter by status"
              className="rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm"
            >
              <option value="all">All statuses</option>
              {SUBMISSION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {SUBMISSION_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm text-neutral-600">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={(e) => toggleSelectAllFiltered(e.target.checked)}
                className="h-4 w-4"
              />
              Select all shown
            </label>
            <span className="text-sm text-neutral-500">
              {filtered.length} of {submissions.length} orders shown
            </span>
          </div>

          {selected.size > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-neutral-900 px-4 py-3 text-white shadow-sm">
              <span className="text-sm font-medium">{selected.size} selected</span>
              <select
                value={bulkStatus}
                onChange={(e) => setBulkStatus(e.target.value as SubmissionStatus)}
                aria-label="Bulk status"
                className="rounded-lg border border-neutral-600 bg-white px-2 py-1.5 text-sm text-neutral-900"
              >
                {SUBMISSION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {SUBMISSION_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
              <button
                onClick={applyBulkStatus}
                disabled={bulkBusy}
                className="rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-neutral-900 hover:bg-neutral-200 disabled:opacity-50"
              >
                {bulkBusy ? "Applying…" : "Apply to selected"}
              </button>
              <button
                onClick={() => setSelected(new Set())}
                className="text-sm text-neutral-300 underline"
              >
                Clear selection
              </button>
            </div>
          )}

          {actionMsg && (
            <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-sm">
              {actionMsg}
            </p>
          )}

          {filtered.length === 0 ? (
            <p className="mt-6 rounded-xl bg-white p-6 text-neutral-600 shadow-sm">
              No orders match your search or filter.
            </p>
          ) : (
            <ul className="mt-6 space-y-3">
              {filtered.map((sub) => (
                <li key={sub.id} className="rounded-xl bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={selected.has(sub.id)}
                        onChange={(e) => toggleSelected(sub.id, e.target.checked)}
                        aria-label={`Select order ${sub.order_number ?? sub.id}`}
                        className="mt-1 h-4 w-4 shrink-0"
                      />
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
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold">{formatMoney(sub.total_cents)}</span>
                      <select
                        value={sub.status}
                        onChange={(e) => setStatus(sub.id, e.target.value as SubmissionStatus)}
                        aria-label="Order status"
                        className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm"
                      >
                        {SUBMISSION_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {SUBMISSION_STATUS_LABELS[s]}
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
                          Discounts{couponDisplayLabel(sub)}
                          {sub.promo_summary ? `: ${sub.promo_summary}` : ""}
                        </dt>
                        <dd>-{formatMoney(sub.discount_cents)}</dd>
                      </div>
                    )}
                    {sub.sale_discount_cents > 0 && (
                      <div className="flex justify-between">
                        <dt>Sale{sub.sale_name ? `: ${sub.sale_name}` : ""}</dt>
                        <dd>-{formatMoney(sub.sale_discount_cents)}</dd>
                      </div>
                    )}
                    {(() => {
                      const adj = parseOrderAdjustments(sub.adjustments);
                      return (
                        <>
                          {adj.seller_discount && adj.seller_discount.discount_cents > 0 && (
                            <div className="flex justify-between">
                              <dt>
                                Seller discount ({describeSellerDiscount(adj.seller_discount)})
                              </dt>
                              <dd>-{formatMoney(adj.seller_discount.discount_cents)}</dd>
                            </div>
                          )}
                          {adj.seller_coupon && adj.seller_coupon.discount_cents > 0 && (
                            <div className="flex justify-between">
                              <dt>Seller coupon: {adj.seller_coupon.code}</dt>
                              <dd>-{formatMoney(adj.seller_coupon.discount_cents)}</dd>
                            </div>
                          )}
                        </>
                      );
                    })()}
                    {sub.shipping_name && (
                      <div className="flex justify-between">
                        <dt>Shipping: {sub.shipping_name}</dt>
                        <dd>{formatMoney(sub.shipping_cents)}</dd>
                      </div>
                    )}
                    {(sub.payment_adjustment_cents ?? 0) !== 0 && (
                      <div className="flex justify-between">
                        <dt>
                          Payment adjustment{sub.payment_method ? ` (${sub.payment_method})` : ""}
                        </dt>
                        <dd>
                          {sub.payment_adjustment_cents > 0 ? "+" : "-"}
                          {formatMoney(Math.abs(sub.payment_adjustment_cents))}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {fieldBlocks.length > 0 && Object.keys(sub.answers ?? {}).length > 0 && (
                    <dl className="mt-2 space-y-1 text-sm">
                      {fieldBlocks.map((b) => {
                        const v = sub.answers[b.id];
                        if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) return null;
                        if (b.type === "agreement") {
                          // Per-item detail lives on the order detail
                          // page; here the count of agreed items.
                          const items = b.agreement_items ?? [];
                          const agreed = items.filter(
                            (it) => sub.answers[agreementItemAnswerKey(b.id, it.id)] === "yes",
                          ).length;
                          return (
                            <div key={b.id} className="flex gap-2">
                              <dt className="font-medium text-neutral-500">{b.label}:</dt>
                              <dd>
                                Agreed to {agreed} of {items.length} item{items.length === 1 ? "" : "s"}
                              </dd>
                            </div>
                          );
                        }
                        return (
                          <div key={b.id} className="flex gap-2">
                            <dt className="font-medium text-neutral-500">{b.label}:</dt>
                            <dd>
                              {b.type === "file_upload" && typeof v === "string"
                                ? (v.split("/").pop() ?? v)
                                : b.type === "calculation"
                                  ? formatCalculationAnswer(b, v)
                                  : Array.isArray(v)
                                    ? v.join(", ")
                                    : v}
                            </dd>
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
                  {sub.payment_due && (
                    <p className="mt-2 text-sm font-medium text-amber-700">
                      Payment due: placed with Request payment later, nothing collected yet.
                    </p>
                  )}
                  {sub.tracking_number && (
                    <p className="mt-2 text-sm text-neutral-600">
                      Tracking:{" "}
                      <span className="whitespace-pre-wrap font-mono text-[13px]">
                        {sub.tracking_number}
                      </span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {filtering && (
            <p className="mt-4 text-sm text-neutral-500">
              {filtered.length} of {submissions.length} orders shown
            </p>
          )}
        </>
      )}
    </div>
  );
}
