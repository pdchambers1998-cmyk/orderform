import type { Product } from "./types";

/**
 * Per-product Sold goals (builder rebuild gap, closed Dec 18, 2026;
 * audit section 3 "Visibility & tags" + effect rows 15-16).
 *
 * A product with sold_goal set shows a progress bar inside its public
 * card, and the MOQ Progress block gains a per-product progress
 * section listing every goal product. Sold counts come from the
 * product_sold_counts RPC (supabase/migration-2026-12-18-sold-goals.sql):
 * quantities summed over the form's submissions whose status is not a
 * dead status (cancelled / return_received / return_refunded).
 *
 * This module is the pure half: goal extraction, progress math, and
 * RPC-row parsing, all unit-tested (lib/sold-goals.test.mjs). The one
 * impure helper, fetchSoldCounts, returns null when the RPC is
 * unavailable (migration not run yet, older deployment) and the
 * renderers treat null as "no bars anywhere" - the graceful
 * degradation the parity program uses for every not-yet-run migration.
 */

/** product_id -> units sold (non-dead statuses). */
export type SoldCounts = Record<string, number>;

/** The product's goal in units, or null when it has none. */
export function productSoldGoal(p: Product): number | null {
  const g = p.sold_goal;
  if (typeof g !== "number" || !Number.isFinite(g) || g <= 0) return null;
  return Math.floor(g);
}

/** Products carrying a goal, in the order given. */
export function goalProducts(products: Product[]): Product[] {
  return products.filter((p) => productSoldGoal(p) != null);
}

export interface SoldGoalProgress {
  sold: number;
  goal: number;
  /** 0-100, clamped: overselling never overflows the bar. */
  pct: number;
  met: boolean;
  remaining: number;
}

/** Progress math for one goal: sold is floored at 0, pct capped at 100. */
export function soldGoalProgress(
  sold: number | null | undefined,
  goal: number,
): SoldGoalProgress {
  const s = Math.max(0, Math.floor(Number(sold) || 0));
  const pct = goal > 0 ? Math.min(100, Math.round((s / goal) * 100)) : 0;
  return {
    sold: s,
    goal,
    pct,
    met: goal > 0 && s >= goal,
    remaining: Math.max(0, goal - s),
  };
}

/**
 * RPC rows -> SoldCounts. PostgREST returns the bigint sum as a number
 * or a numeric string depending on the driver path, so both are
 * accepted; malformed rows are skipped rather than failing the page.
 */
export function parseSoldCounts(rows: unknown): SoldCounts {
  const out: SoldCounts = {};
  if (!Array.isArray(rows)) return out;
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const row = r as { product_id?: unknown; sold_quantity?: unknown };
    if (typeof row.product_id !== "string" || row.product_id === "") continue;
    const n = Number(row.sold_quantity);
    if (!Number.isFinite(n)) continue;
    out[row.product_id] = Math.max(0, Math.floor(n));
  }
  return out;
}

/** The slice of the Supabase client fetchSoldCounts needs. */
export interface RpcClient {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
}

/**
 * One RPC call for the whole form. Returns null on any failure (the
 * function does not exist until the migration runs) so callers can
 * pass the result straight through: null = render no goal bars.
 */
export async function fetchSoldCounts(
  client: RpcClient,
  formId: string,
): Promise<SoldCounts | null> {
  try {
    const { data, error } = await client.rpc("product_sold_counts", {
      p_form_id: formId,
    });
    if (error) return null;
    return parseSoldCounts(data);
  } catch {
    return null;
  }
}
