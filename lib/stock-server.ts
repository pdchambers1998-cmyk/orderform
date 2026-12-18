import type { SupabaseClient } from "@supabase/supabase-js";
import {
  formatStockError,
  stockTransitionFor,
  toStockItems,
  type StockAdjustResult,
  type StockItemInput,
  type StockReplaceResult,
} from "./stock";
import type { ProductVariant, Submission, SubmissionStatus } from "./types";

interface StockRow {
  product_id: string | null;
  variant_id: string | null;
  variant_name: string | null;
  quantity: number;
}

/**
 * The order's current item rows, with legacy variant resolution: items
 * written before variant_id was recorded are matched to their variant
 * by name within the product's current variants, so stock movements
 * land in the right pool.
 */
async function loadStockRows(
  admin: SupabaseClient,
  submission: Submission,
): Promise<StockRow[]> {
  const { data: itemRows } = await admin
    .from("submission_items")
    .select("product_id, variant_id, variant_name, quantity")
    .eq("submission_id", submission.id);
  let rows = (itemRows ?? []) as StockRow[];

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
  return rows;
}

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

  const rows = await loadStockRows(admin, submission);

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

/**
 * Replace an applied order's stock quantities with an edited set
 * (P1-11, Edit Order). The order keeps stock_applied = true throughout:
 * this is neither a restore nor a fresh apply, and it must be atomic -
 * a half-moved replacement would double-count or strand stock.
 *
 * Primary path: the replace_order_stock RPC (migration
 * 2026-12-17-order-edits.sql), which does the whole swap in ONE
 * transaction: locks the submission and product rows, checks every
 * tracked pool against (remaining + what this order gives back),
 * applies the net deltas, and leaves the flag set. Its math is the
 * pure planStockReplacement in lib/stock.ts.
 *
 * Fallback (the migration has not run yet, so the function does not
 * exist): the two-call composition of the EXISTING RPC - restore the
 * old items (flag flips false), then apply the new items (flag flips
 * true). Each call is itself atomic and exactly-once via the flag. If
 * the apply fails (the new quantities no longer fit), the old items
 * are re-applied as compensation before returning the failure, so the
 * order is left exactly as it was. If even the compensation fails,
 * the error says stock needs attention rather than pretending.
 *
 * Orders whose stock is not applied (cancelled, or never decremented)
 * are stock-neutral here by definition: { ok: true, ran: false }.
 */
export async function runStockReplacement(
  admin: SupabaseClient,
  submission: Submission,
  newItems: StockItemInput[],
): Promise<{ ok: true; ran: boolean } | { ok: false; error: string }> {
  if (!submission.stock_applied) return { ok: true, ran: false };

  const oldItems = toStockItems(await loadStockRows(admin, submission));
  const nextItems = toStockItems(newItems);

  const { data, error } = await admin.rpc("replace_order_stock", {
    p_submission_id: submission.id,
    p_old_items: oldItems,
    p_new_items: nextItems,
  });
  const result = data as StockReplaceResult | null;
  if (!error && result?.ok) return { ok: true, ran: Boolean(result.changed) };
  if (!error && result && !result.ok && result.failure) {
    // A definitive availability verdict from the RPC: no fallback can
    // change it, and nothing has moved (the RPC is one transaction).
    return { ok: false, error: formatStockError(result.failure) };
  }
  if (!error && result && !result.ok) {
    return {
      ok: false,
      error: "Could not update this order's stock, so the edit was not saved.",
    };
  }

  // The replace function is unavailable (pre-migration) or faulted
  // before doing anything (a PL/pgSQL error rolls its transaction
  // back, so stock is untouched): compose the swap from the existing
  // exactly-once RPC.
  console.error("stock: replace_order_stock unavailable, using fallback", error);
  const callState = async (items: StockItemInput[], applied: boolean) => {
    const res = await admin.rpc("set_order_stock_state", {
      p_submission_id: submission.id,
      p_items: items,
      p_applied: applied,
    });
    return {
      result: res.data as StockAdjustResult | null,
      error: res.error,
    };
  };

  const restore = await callState(oldItems, false);
  if (restore.error || !restore.result?.ok) {
    // Nothing has moved (the flag is still set): safe to abort.
    console.error("stock: replacement fallback restore failed", restore.error ?? restore.result);
    return {
      ok: false,
      error: "Could not update this order's stock, so the edit was not saved.",
    };
  }

  const apply = await callState(nextItems, true);
  if (!apply.error && apply.result?.ok) return { ok: true, ran: true };

  const applyError = apply.result?.failure
    ? formatStockError(apply.result.failure)
    : "Could not update this order's stock, so the edit was not saved.";
  // Compensation: put the old quantities back so the order's stock
  // position is exactly what it was before the edit was attempted.
  const undo = await callState(oldItems, true);
  if (undo.error || !undo.result?.ok) {
    console.error(
      "stock: replacement compensation FAILED for order",
      submission.id,
      undo.error ?? undo.result,
    );
    return {
      ok: false,
      error:
        "The edit was not saved, and this order's stock could not be put back automatically. Check its stock before editing again.",
    };
  }
  return { ok: false, error: applyError };
}
