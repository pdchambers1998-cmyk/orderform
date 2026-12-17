import { NextResponse } from "next/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { notifyStatusChange } from "@/lib/notify";
import { runStockTransition } from "@/lib/stock-server";
import type { Submission, SubmissionStatus } from "@/lib/types";

const STATUSES: SubmissionStatus[] = ["new", "paid", "shipped", "done", "cancelled"];

/**
 * Dashboard status changes go through this route (instead of a direct
 * client-side update) so paid/shipped transitions can email the buyer
 * (item 18). RLS still scopes the read/update to forms the signed-in user
 * can access.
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

  let body: { submission_id?: string; status?: string };
  try {
    body = (await req.json()) as { submission_id?: string; status?: string };
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const status = body.status as SubmissionStatus;
  if (!body.submission_id || !STATUSES.includes(status)) {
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

  // Stock transitions (P0-3): moving into "cancelled" restores the order's
  // stock, moving back out re-applies the decrement, each exactly once via
  // submissions.stock_applied (see lib/stock.ts). The RPC runs on the
  // service-role client (it is not executable by anon/authenticated);
  // without one, the status change proceeds and stock stays as-is. This
  // runs BEFORE the status update: a failed re-apply (stock no longer
  // covers the order) leaves the status unchanged.
  const admin = getAdminSupabase();
  if (admin) {
    const outcome = await runStockTransition(admin, submission, status);
    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: 400 });
    }
  }

  const { error } = await supabase
    .from("submissions")
    .update({ status })
    .eq("id", body.submission_id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (status === "paid" || status === "shipped") {
    const { data: form } = await supabase
      .from("forms")
      .select("title")
      .eq("id", submission.form_id)
      .single();
    await notifyStatusChange({
      formTitle: (form?.title as string) ?? "your order",
      submission: { ...submission, status },
      status,
    });
  }

  return NextResponse.json({ ok: true });
}
