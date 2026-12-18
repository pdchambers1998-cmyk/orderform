import { NextResponse } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { changeOrderStatus } from "@/lib/order-status";
import { notifyTrackingAdded } from "@/lib/notify";
import {
  SHIPPED_STATUSES,
  type Submission,
} from "@/lib/types";

/** Tracking numbers are stored one per line, blank lines dropped. */
function normalizeTracking(raw: string | null): string | null {
  if (!raw) return null;
  const lines = raw
    .split("\n")
    .map((n) => n.trim())
    .filter(Boolean);
  return lines.length > 0 ? lines.join("\n") : null;
}

/**
 * Seller edits to an order's tracking numbers and private notes (P0-4).
 *
 * Tracking follows the reference behaviour: the first time tracking is added
 * to an order that has not shipped yet, saving marks the order Shipped -
 * through the shared status path (lib/order-status.ts), so stock semantics
 * and the buyer email (which includes the tracking numbers) match a manual
 * status change. If the order already shipped (or is complete), the buyer
 * instead gets the "tracking added" email. Editing or clearing existing
 * tracking, and all seller-notes saves, are silent.
 *
 * Seller notes are private: they are stored on the order, shown only in
 * the dashboard, and never included in buyer emails.
 */
export async function POST(req: Request) {
  const supabase = await getServerSupabase();
  if (!supabase) {
    return NextResponse.json(
      { error: "Server is not configured yet." },
      { status: 503 },
    );
  }
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  let body: {
    submission_id?: string;
    tracking_number?: string | null;
    seller_notes?: string | null;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const hasTracking = "tracking_number" in body;
  const hasNotes = "seller_notes" in body;
  if (!body.submission_id || (!hasTracking && !hasNotes)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const { data: sub } = await supabase
    .from("submissions")
    .select("*")
    .eq("id", body.submission_id)
    .single();
  if (!sub) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  const submission = sub as Submission;

  const patch: { tracking_number?: string | null; seller_notes?: string | null } = {};
  let nextTracking = submission.tracking_number;
  if (hasTracking) {
    nextTracking = normalizeTracking(body.tracking_number ?? null);
    patch.tracking_number = nextTracking;
  }
  if (hasNotes) {
    const notes = (body.seller_notes ?? "").trim();
    patch.seller_notes = notes.length > 0 ? notes : null;
  }

  const { error } = await supabase
    .from("submissions")
    .update(patch)
    .eq("id", submission.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  const updated: Submission = { ...submission, ...patch };

  let markedShipped = false;
  const firstTrackingAdd =
    hasTracking && !submission.tracking_number && !!nextTracking;
  if (firstTrackingAdd && submission.status !== "cancelled") {
    if (
      !SHIPPED_STATUSES.includes(submission.status) &&
      submission.status !== "done"
    ) {
      // Mark shipped through the shared path: the shipped buyer email it
      // sends includes the tracking numbers just saved.
      const outcome = await changeOrderStatus(supabase, updated, "shipped");
      if (!outcome.ok) {
        return NextResponse.json({ error: outcome.error }, { status: 400 });
      }
      markedShipped = true;
    } else {
      const { data: form } = await supabase
        .from("forms")
        .select("title")
        .eq("id", submission.form_id)
        .single();
      await notifyTrackingAdded({
        formTitle: (form?.title as string) ?? "your order",
        submission: updated,
      });
    }
  }

  return NextResponse.json({
    ok: true,
    status: markedShipped ? "shipped" : submission.status,
    marked_shipped: markedShipped,
  });
}
