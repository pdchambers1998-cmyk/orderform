import type { Block, SubmissionStatus } from "@/lib/types";

/**
 * Poll results (P1-9 tranche 2). A poll block's answer is recorded per
 * order like any other field (the chosen option's text). The aggregate
 * below is the seller-side roll-up shown on the form's Orders page:
 * simple per-option counts over non-cancelled orders.
 *
 * Design note: the audit could NOT verify a reference-product aggregate display
 * (the audited account had no orders), so this count panel is an
 * OrderForm design choice, not a parity claim.
 */

export interface PollResult {
  block: Block;
  /** Count per option text (block options first, then any stray values). */
  counts: { option: string; count: number }[];
  /** Orders that answered this poll. */
  total: number;
}

/** Per-option counts for one poll block over a set of orders. */
export function countPollAnswers(
  block: Block,
  orders: { status: SubmissionStatus; answers: Record<string, string | string[]> }[],
): PollResult {
  const tally = new Map<string, number>();
  let total = 0;
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    const v = order.answers?.[block.id];
    if (typeof v !== "string" || v.trim() === "") continue;
    tally.set(v, (tally.get(v) ?? 0) + 1);
    total++;
  }
  const options = (block.options ?? []).filter(Boolean);
  const counts = options.map((option) => ({ option, count: tally.get(option) ?? 0 }));
  for (const [option, count] of tally) {
    if (!options.includes(option)) counts.push({ option, count });
  }
  return { block, counts, total };
}

/** Results for every poll block on a form that has at least one answer. */
export function pollResultsForForm(
  blocks: Block[],
  orders: { status: SubmissionStatus; answers: Record<string, string | string[]> }[],
): PollResult[] {
  return blocks
    .filter((b) => b.type === "poll")
    .map((b) => countPollAnswers(b, orders))
    .filter((r) => r.total > 0);
}
