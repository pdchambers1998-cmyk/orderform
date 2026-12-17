import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminSupabase } from "./supabase/server";
import { notifyStatusChange } from "./notify";
import { runStockTransition } from "./stock-server";
import type { Submission, SubmissionStatus } from "./types";

/**
 * The one path every dashboard status change goes through (P0-4), shared by
 * the single-order route, the bulk route, and the order-details route (when
 * saving tracking marks an order shipped):
 *
 * 1. Stock transition first (P0-3): moving into "cancelled" restores the
 *    order's stock, moving back out re-applies the decrement, each exactly
 *    once via submissions.stock_applied (see lib/stock.ts). The RPC runs on
 *    the service-role client; without one, the status change proceeds and
 *    stock stays as-is. A failed re-apply (stock no longer covers the
 *    order) returns { ok: false } and the caller must leave the status
 *    unchanged.
 * 2. The status update itself, on the caller's RLS-scoped client.
 * 3. The buyer status email via lib/notify.ts (which itself decides which
 *    statuses are buyer-meaningful and no-ops otherwise).
 */
export async function changeOrderStatus(
  supabase: SupabaseClient,
  submission: Submission,
  nextStatus: SubmissionStatus,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (submission.status === nextStatus) return { ok: true };

  const admin = getAdminSupabase();
  if (admin) {
    const outcome = await runStockTransition(admin, submission, nextStatus);
    if (!outcome.ok) return { ok: false, error: outcome.error };
  }

  const { error } = await supabase
    .from("submissions")
    .update({ status: nextStatus })
    .eq("id", submission.id);
  if (error) return { ok: false, error: error.message };

  const { data: form } = await supabase
    .from("forms")
    .select("title")
    .eq("id", submission.form_id)
    .single();
  await notifyStatusChange({
    formTitle: (form?.title as string) ?? "your order",
    submission: { ...submission, status: nextStatus },
    status: nextStatus,
  });
  return { ok: true };
}
