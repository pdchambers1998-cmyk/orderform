import type { SupabaseClient } from "@supabase/supabase-js";
import {
  formatStockError,
  stockTransitionFor,
  toStockItems,
  type StockAdjustResult,
} from "./stock";
import type { ProductVariant, Submission, SubmissionStatus } from "./types";

/**
 * Server-side execution of a stock transition for one order (P0-3).
 * Shared by the dashboard status route and the v1 API so both paths move
 * stock identically. The decision (whether a transition is needed at all)
 * is the pure stockTransitionFor in lib/stock.ts; this runs it against
 * the set_order_stock_state RPC on a service-role client.
 *
 * Returns { ok: false } only when a re-apply (un-cancel) cannot be
 * honoured: the caller must then leave the order's status unchanged.
 * Restore-side infrastructure failures are logged and reported as ok:
 * the cancellation proceeds and stock_applied stays true, so a later
 * un-cancel will not double-apply.
 */
export async function runStockTransition(
  admin: SupabaseClient,
  submission: Submission,
  nextStatus: SubmissionStatus,
): Promise<{ ok: true; ran: boolean } | { ok: false; error: string }> {
  const transition = stockTransitionFor(
    submission.status,
    nextStatus,
    submission.stock_applied,
  );
  if (!transition) return { ok: true, ran: false };

  const { data: itemRows } = await admin
    .from("submission_items")
    .select("product_id, variant_id, variant_name, quantity")
    .eq("submission_id", submission.id);
  let rows = (itemRows ?? []) as {
    product_id: string | null;
    variant_id: string | null;
    variant_name: string | null;
    quantity: number;
  }[];

  // Items written before variant_id was recorded: resolve the variant by
  // name within the product's current variants so the restore/re-apply
  // lands in the right pool.
  if (rows.some((r) => r.product_id && !r.variant_id && r.variant_name)) {
    const { data: productRows } = await admin
      .from("products")
      .select("id, variants")
      .eq("form_id", submission.form_id);
    const variantsByProduct = new Map(
      (productRows ?? []).map((p) => [
        p.id as string,
        (p.variants ?? []) as ProductVariant[],
      ]),
    );
    rows = rows.map((r) => {
      if (r.product_id && !r.variant_id && r.variant_name) {
        const match = (variantsByProduct.get(r.product_id) ?? []).find(
          (v) => v.name === r.variant_name,
        );
        if (match) return { ...r, variant_id: match.id };
      }
      return r;
    });
  }

  const { data: stockData, error: stockError } = await admin.rpc(
    "set_order_stock_state",
    {
      p_submission_id: submission.id,
      p_items: toStockItems(rows),
      p_applied: transition === "apply",
    },
  );
  const stockResult = stockData as StockAdjustResult | null;

  if (transition === "apply" && (stockError || !stockResult?.ok)) {
    return {
      ok: false,
      error: stockResult?.failure
        ? formatStockError(stockResult.failure)
        : "Could not re-apply this order's stock, so its status was left unchanged.",
    };
  }
  if (stockError || !stockResult?.ok) {
    console.error("stock: restore failed", stockError ?? stockResult);
  }
  return { ok: true, ran: true };
}
