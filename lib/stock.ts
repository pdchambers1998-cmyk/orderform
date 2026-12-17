import type { SubmissionStatus } from "./types";

/**
 * Stock decrement / restore decisions (P0-3).
 *
 * The actual stock mutation lives in the Postgres RPC
 * `set_order_stock_state` (see supabase/migration-2026-12-17-stock.sql):
 * it locks the submission and product rows, checks every tracked pool
 * before applying any delta, and flips `submissions.stock_applied` in the
 * same transaction, so an order's stock is taken exactly once and restored
 * exactly once. This module holds the pure decisions the API routes make
 * around that RPC so they can be unit-tested without a database.
 */

export interface StockItemInput {
  product_id: string;
  variant_id: string | null;
  quantity: number;
}

export interface StockFailure {
  product_id: string;
  product_name: string;
  variant_id: string | null;
  variant_name: string | null;
  available: number;
}

/** Shape returned by the set_order_stock_state RPC. */
export interface StockAdjustResult {
  ok: boolean;
  changed?: boolean;
  error?: string;
  failure?: StockFailure;
}

/**
 * Normalize order lines / submission items into the RPC's items payload.
 * Rows whose product was deleted (product_id null) and non-positive
 * quantities are dropped: there is no pool left to adjust for them.
 * Aggregation per product / variant happens inside the RPC.
 */
export function toStockItems(
  rows: {
    product_id: string | null;
    variant_id?: string | null;
    quantity: number;
  }[],
): StockItemInput[] {
  return rows
    .filter((r) => r.product_id && r.quantity > 0)
    .map((r) => ({
      product_id: r.product_id as string,
      variant_id: r.variant_id ?? null,
      quantity: r.quantity,
    }));
}

/** Buyer-facing availability error, matching the submit route's style. */
export function formatStockError(failure: StockFailure): string {
  return failure.variant_name
    ? `Only ${failure.available} × ${failure.product_name} (${failure.variant_name}) available.`
    : `Only ${failure.available} × ${failure.product_name} available.`;
}

export type StockTransition = "apply" | "restore" | null;

/**
 * Which stock action (if any) a status change needs, given the order's
 * current stock_applied flag:
 * - into "cancelled" with stock applied  -> restore it (exactly once)
 * - out of "cancelled" with stock unapplied -> re-apply the decrement
 * - anything else (including repeated cancels, or transitions where the
 *   flag already matches the target state) -> no stock movement
 */
export function stockTransitionFor(
  prev: SubmissionStatus,
  next: SubmissionStatus,
  stockApplied: boolean,
): StockTransition {
  if (next === "cancelled" && prev !== "cancelled") {
    return stockApplied ? "restore" : null;
  }
  if (prev === "cancelled" && next !== "cancelled") {
    return stockApplied ? null : "apply";
  }
  return null;
}
