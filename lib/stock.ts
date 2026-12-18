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

/** Shape returned by the replace_order_stock RPC (P1-11). */
export interface StockReplaceResult {
  ok: boolean;
  changed?: boolean;
  error?: string;
  failure?: StockFailure;
}

export type StockPoolKey = string;

/** Pool identity: one pool per product, plus one per variant. */
export function stockPoolKey(productId: string, variantId: string | null): StockPoolKey {
  return `${productId}::${variantId ?? ""}`;
}

/**
 * Aggregate order items into per-pool quantities. An item contributes
 * its quantity to its product's pool and, when it names a variant, to
 * that variant's pool too (the two pools are tracked independently,
 * exactly as set_order_stock_state treats them).
 */
export function aggregateStockQuantities(
  items: StockItemInput[],
): Map<StockPoolKey, { product_id: string; variant_id: string | null; quantity: number }> {
  const out = new Map<
    StockPoolKey,
    { product_id: string; variant_id: string | null; quantity: number }
  >();
  const bump = (productId: string, variantId: string | null, qty: number) => {
    const key = stockPoolKey(productId, variantId);
    const cur = out.get(key) ?? { product_id: productId, variant_id: variantId, quantity: 0 };
    cur.quantity += qty;
    out.set(key, cur);
  };
  for (const item of items) {
    if (item.quantity <= 0) continue;
    bump(item.product_id, null, item.quantity);
    if (item.variant_id) bump(item.product_id, item.variant_id, item.quantity);
  }
  return out;
}

export interface StockPoolState {
  product_id: string;
  variant_id: string | null;
  product_name: string;
  variant_name: string | null;
  /** Remaining count; null = untracked pool (never checked, never moved). */
  stock_quantity: number | null;
}

/**
 * The replace_order_stock decision (P1-11), mirrored here in pure form
 * so it is unit-testable: the RPC implements exactly this math in SQL.
 *
 * An edit replaces the quantities an applied order holds. For every
 * tracked pool the new quantity must fit in what is available PLUS
 * what this order itself gives back (available + old), checked for
 * every pool before any delta is returned. The delta per pool is
 * old - new (positive puts stock back). Untracked pools never move.
 */
export function planStockReplacement(args: {
  oldItems: StockItemInput[];
  newItems: StockItemInput[];
  pools: StockPoolState[];
}): { ok: true; deltas: { product_id: string; variant_id: string | null; delta: number }[] } | { ok: false; failure: StockFailure } {
  const oldQty = aggregateStockQuantities(args.oldItems);
  const newQty = aggregateStockQuantities(args.newItems);
  const poolByKey = new Map(
    args.pools.map((p) => [stockPoolKey(p.product_id, p.variant_id), p]),
  );
  const keys = new Set([...oldQty.keys(), ...newQty.keys()]);

  for (const key of keys) {
    const pool = poolByKey.get(key);
    if (!pool || pool.stock_quantity == null) continue;
    const wanted = newQty.get(key)?.quantity ?? 0;
    const held = oldQty.get(key)?.quantity ?? 0;
    const available = pool.stock_quantity + held;
    if (wanted > available) {
      return {
        ok: false,
        failure: {
          product_id: pool.product_id,
          product_name: pool.product_name,
          variant_id: pool.variant_id,
          variant_name: pool.variant_name,
          available,
        },
      };
    }
  }

  const deltas: { product_id: string; variant_id: string | null; delta: number }[] = [];
  for (const key of keys) {
    const pool = poolByKey.get(key);
    if (!pool || pool.stock_quantity == null) continue;
    const delta = (oldQty.get(key)?.quantity ?? 0) - (newQty.get(key)?.quantity ?? 0);
    if (delta !== 0) {
      deltas.push({ product_id: pool.product_id, variant_id: pool.variant_id, delta });
    }
  }
  return { ok: true, deltas };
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
