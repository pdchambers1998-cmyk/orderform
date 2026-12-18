"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABELS,
  type SubmissionStatus,
} from "@/lib/types";

/**
 * Seller controls on the order detail page (P0-4): the full status control
 * (same shared /api/orders/status path as the orders list, so cancel /
 * un-cancel stock semantics are identical), tracking numbers (one per line;
 * the first save on an unshipped order also marks it Shipped and emails the
 * buyer - see /api/orders/update), and private seller notes.
 */
export default function OrderDetailControls({
  submissionId,
  initialStatus,
  initialTracking,
  initialNotes,
  autoMarkPaid = false,
  hasProof = false,
}: {
  submissionId: string;
  initialStatus: SubmissionStatus;
  initialTracking: string | null;
  initialNotes: string | null;
  /** Payment Proof block's auto-mark toggle (builder rebuild): offer one-click verify & mark Paid. */
  autoMarkPaid?: boolean;
  hasProof?: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<SubmissionStatus>(initialStatus);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);

  const [tracking, setTracking] = useState(initialTracking ?? "");
  const [trackingMsg, setTrackingMsg] = useState<string | null>(null);
  const [trackingSaving, setTrackingSaving] = useState(false);

  const [notes, setNotes] = useState(initialNotes ?? "");
  const [notesMsg, setNotesMsg] = useState<string | null>(null);
  const [notesSaving, setNotesSaving] = useState(false);

  async function postJson(url: string, payload: unknown): Promise<any> {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
    return data;
  }

  async function changeStatus(next: SubmissionStatus) {
    const prev = status;
    setStatus(next);
    setStatusError(null);
    setStatusSaving(true);
    try {
      await postJson("/api/orders/status", { submission_id: submissionId, status: next });
      router.refresh();
    } catch (err) {
      setStatus(prev);
      setStatusError(err instanceof Error ? err.message : "Status update failed.");
    } finally {
      setStatusSaving(false);
    }
  }

  async function saveTracking() {
    setTrackingSaving(true);
    setTrackingMsg(null);
    try {
      const data = await postJson("/api/orders/update", {
        submission_id: submissionId,
        tracking_number: tracking,
      });
      setTrackingMsg(
        data.marked_shipped
          ? "Saved. The order was marked Shipped and the buyer was emailed their tracking."
          : "Saved.",
      );
      if (data.status) setStatus(data.status as SubmissionStatus);
      router.refresh();
    } catch (err) {
      setTrackingMsg(err instanceof Error ? err.message : "Could not save tracking.");
    } finally {
      setTrackingSaving(false);
    }
  }

  async function saveNotes() {
    setNotesSaving(true);
    setNotesMsg(null);
    try {
      await postJson("/api/orders/update", {
        submission_id: submissionId,
        seller_notes: notes,
      });
      setNotesMsg("Saved.");
      router.refresh();
    } catch (err) {
      setNotesMsg(err instanceof Error ? err.message : "Could not save notes.");
    } finally {
      setNotesSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-semibold">Order status</h2>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <select
            aria-label="Order status"
            value={status}
            disabled={statusSaving}
            onChange={(e) => changeStatus(e.target.value as SubmissionStatus)}
            className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm"
          >
            {SUBMISSION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {SUBMISSION_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          {statusSaving && <span className="text-sm text-neutral-500">Saving…</span>}
        </div>
        {autoMarkPaid && hasProof && status === "new" && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-sm text-emerald-900">
              This booth auto-marks orders Paid when you verify the payment proof.
            </p>
            <button
              onClick={() => void changeStatus("paid")}
              disabled={statusSaving}
              className="mt-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Verify payment proof &amp; mark Paid
            </button>
          </div>
        )}
        {statusError && <p className="mt-2 text-sm text-red-600">{statusError}</p>}
        <p className="mt-2 text-xs text-neutral-500">
          Cancelling an order returns its items to stock; un-cancelling takes them back
          out. The buyer is emailed when the order is paid, shipped, ready for pickup, or
          completed.
        </p>
      </section>

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-semibold">Tracking</h2>
        <label className="mt-3 block text-sm text-neutral-600" htmlFor="tracking-numbers">
          Tracking numbers, one per line
        </label>
        <textarea
          id="tracking-numbers"
          value={tracking}
          onChange={(e) => setTracking(e.target.value)}
          rows={3}
          placeholder={"1Z999AA10123456784"}
          className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 font-mono text-[13px]"
        />
        <div className="mt-3 flex items-center gap-3">
          <button
            onClick={saveTracking}
            disabled={trackingSaving}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-50"
          >
            {trackingSaving ? "Saving…" : "Save tracking"}
          </button>
          {trackingMsg && <span className="text-sm text-neutral-600">{trackingMsg}</span>}
        </div>
        <p className="mt-2 text-xs text-neutral-500">
          Adding tracking to an order that has not shipped yet marks it Shipped and emails
          the numbers to the buyer.
        </p>
      </section>

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="font-semibold">Seller notes</h2>
        <label className="mt-3 block text-sm text-neutral-600" htmlFor="seller-notes">
          Private notes about this order
        </label>
        <textarea
          id="seller-notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={4}
          placeholder="Anything you want to remember about this order…"
          className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
        />
        <div className="mt-3 flex items-center gap-3">
          <button
            onClick={saveNotes}
            disabled={notesSaving}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-50"
          >
            {notesSaving ? "Saving…" : "Save notes"}
          </button>
          {notesMsg && <span className="text-sm text-neutral-600">{notesMsg}</span>}
        </div>
        <p className="mt-2 text-xs text-neutral-500">
          Private: only people who can manage this form can see these notes. They are never
          shown to the buyer or included in emails.
        </p>
      </section>
    </div>
  );
}
