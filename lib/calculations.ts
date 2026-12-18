import { formatMoney, type Block } from "@/lib/types";
import { visibleBlockIds, type AnswerMap } from "@/lib/conditions";

/**
 * Calculation field engine (P1-9 tranche 2; BACKEND-PARITY.md "Logic"
 * table). The parity doc's reference model is a formula over
 * `{Field Label}` refs with a Number / Currency / Percent display
 * (help-doc row, PARTIAL: the formula syntax itself was not opened in
 * the audit). OrderForm ships the constrained model: one operation
 * (sum / average / product / difference of exactly two) over
 * seller-selected numeric sources, with the same three display modes
 * and a ref-style formula line generated from the source labels.
 *
 * Sources are the numeric answer fields: number, slider, price,
 * rating, and other calculation fields (acyclic; cycles are a
 * save-validation error and evaluate to no value here). The result is
 * displayed live to the buyer and recorded with the order's answers as
 * a plain number string. It NEVER enters lib/pricing.ts: the pricing
 * engine does not read answers at all, and this module is never
 * imported by it.
 *
 * Empty-source semantics mirror the conditions engine: a source with
 * no usable number is ABSENT, not zero. Sum and product run over the
 * present sources (product's identity is 1), average divides by the
 * present count, and difference needs both sources present. When no
 * source is present the result is null and the field shows a dash.
 */

/** Can this block's answer feed a calculation? */
export function isCalculationSource(block: Block): boolean {
  switch (block.type) {
    case "number":
    case "slider":
    case "price":
    case "rating":
    case "calculation":
      return true;
    default:
      return false;
  }
}

function parseSourceNumber(raw: string | string[] | undefined): number | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number.parseFloat(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * Evaluate one calculation block against an answers map. Other
 * calculation sources resolve recursively (memoized per call); a
 * reference cycle or a missing/non-numeric source yields null for
 * that branch rather than throwing.
 */
export function evaluateCalculation(
  block: Block,
  blocks: Block[],
  values: AnswerMap,
): number | null {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const memo = new Map<string, number | null>();
  const visiting = new Set<string>();

  const resolve = (b: Block): number | null => {
    if (memo.has(b.id)) return memo.get(b.id) ?? null;
    if (b.type !== "calculation") {
      const v = parseSourceNumber(values[b.id]);
      memo.set(b.id, v);
      return v;
    }
    if (visiting.has(b.id)) return null; // cycle: no value (save validation blocks this)
    visiting.add(b.id);
    const v = compute(b);
    visiting.delete(b.id);
    memo.set(b.id, v);
    return v;
  };

  const compute = (calc: Block): number | null => {
    const cfg = calc.calculation;
    if (!cfg || !Array.isArray(cfg.source_ids) || cfg.source_ids.length === 0)
      return null;
    const present: number[] = [];
    for (const id of cfg.source_ids) {
      const source = byId.get(id);
      if (!source || !isCalculationSource(source)) continue;
      const v = resolve(source);
      if (v != null) present.push(v);
    }
    switch (cfg.operation) {
      case "sum":
        return present.length ? present.reduce((a, b) => a + b, 0) : null;
      case "product":
        return present.length ? present.reduce((a, b) => a * b, 1) : null;
      case "average":
        return present.length
          ? present.reduce((a, b) => a + b, 0) / present.length
          : null;
      case "difference": {
        // Exactly two sources, first minus second; both must be present.
        if (cfg.source_ids.length !== 2 || present.length !== 2) return null;
        return present[0] - present[1];
      }
      default:
        return null;
    }
  };

  // Enter through resolve() so the root block itself is on the
  // visiting stack: a cycle back to it reads as no value for that
  // branch instead of recursing into a second computation.
  return resolve(block);
}

/** The canonical answer string for a computed value (float dust trimmed). */
export function calculationAnswerString(value: number): string {
  return String(Number(value.toFixed(6)));
}

/**
 * Answers enriched with every VISIBLE calculation block's computed
 * value, iterated to a fixed point (a calculation may feed another
 * calculation, and a calculation may be the source of a condition, so
 * visibility is recomputed as values land). Used by both renderers for
 * the live display + visibility, and by the submit route so the stored
 * value is the server's own computation, not whatever the client sent.
 * A calculation with no result records "" (no value).
 */
export function withCalculationAnswers(blocks: Block[], answers: AnswerMap): AnswerMap {
  const calcs = blocks.filter((b) => b.type === "calculation");
  if (calcs.length === 0) return answers;
  let out = answers;
  for (let round = 0; round <= calcs.length; round++) {
    const visible = visibleBlockIds(blocks, out);
    let changed = false;
    const next: AnswerMap = { ...out };
    for (const calc of calcs) {
      if (!visible.has(calc.id)) continue;
      const value = evaluateCalculation(calc, blocks, out);
      const text = value == null ? "" : calculationAnswerString(value);
      if ((next[calc.id] ?? "") !== text) {
        next[calc.id] = text;
        changed = true;
      }
    }
    out = next;
    if (!changed) break;
  }
  return out;
}

/**
 * Format a STORED calculation answer for display (FIXES-ROUND-2
 * F10a). The stored answer is the plain number string ("400"); the
 * seller order views printed it raw while the buyer-facing surfaces
 * format it by the block's display mode ("$400.00"). Non-numeric
 * leftovers pass through untouched.
 */
export function formatCalculationAnswer(
  block: Block,
  raw: string | string[] | undefined,
): string {
  if (typeof raw !== "string") return Array.isArray(raw) ? raw.join(", ") : "";
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? formatCalculationResult(block, n) : raw;
}

/** Trim a number for display: at most 4 decimals, no trailing zeros. */
function trimNumber(value: number): string {
  return String(Number(value.toFixed(4)));
}

/** The buyer-facing rendering of a computed value, per the display mode. */
export function formatCalculationResult(block: Block, value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  switch (block.calculation?.display) {
    case "currency":
      return formatMoney(Math.round(value * 100));
    case "percent":
      // The raw result with a % sign: sources are plain numbers, so the
      // seller designs the operation to land on the percent figure.
      return `${trimNumber(value)}%`;
    default:
      return trimNumber(value);
  }
}

const OPERATION_GLYPH = {
  sum: "+",
  average: "+",
  product: "×",
  difference: "−",
} as const;

/**
 * The ref-style formula line for a calculation, reference-flavored:
 * "{Hours} + {Rate}", "average of {A}, {B}", "{A} − {B}". Deleted
 * sources render as "(deleted field)" so the builder shows the break.
 */
export function calculationFormulaText(
  block: Block,
  blocks: Block[],
  labelOf: (block: Block) => string,
): string {
  const cfg = block.calculation;
  if (!cfg || cfg.source_ids.length === 0) return "No sources selected yet.";
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const refs = cfg.source_ids.map((id) => {
    const source = byId.get(id);
    return source ? `{${labelOf(source)}}` : "{deleted field}";
  });
  if (cfg.operation === "average") return `average of ${refs.join(", ")}`;
  return refs.join(` ${OPERATION_GLYPH[cfg.operation]} `);
}

// ------------------------------------------------------------ validation
export interface CalculationIssue {
  blockId: string;
  message: string;
}

/**
 * Structural problems with calculation fields, for save validation:
 * no sources, too few sources for the operation, a difference without
 * exactly two, deleted sources, sources that hold no number, duplicate
 * sources, and reference cycles between calculations.
 */
export function calculationIssues(
  blocks: Block[],
  labelOf: (block: Block) => string,
): CalculationIssue[] {
  const issues: CalculationIssue[] = [];
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const name = (b: Block) => `"${labelOf(b)}"`;
  const calcs = blocks.filter((b) => b.type === "calculation");

  for (const calc of calcs) {
    const cfg = calc.calculation;
    const ids = cfg?.source_ids ?? [];
    if (!cfg || ids.length === 0) {
      issues.push({
        blockId: calc.id,
        message: `${name(calc)} has no sources yet. Pick the fields it should calculate from.`,
      });
      continue;
    }
    if (cfg.operation === "difference" && ids.length !== 2)
      issues.push({
        blockId: calc.id,
        message: `${name(calc)} is a difference, which needs exactly two sources (first minus second). It has ${ids.length}.`,
      });
    if (cfg.operation !== "difference" && ids.length < 2)
      issues.push({
        blockId: calc.id,
        message: `${name(calc)} needs at least two sources to ${cfg.operation === "average" ? "average" : cfg.operation}.`,
      });
    if (new Set(ids).size !== ids.length)
      issues.push({
        blockId: calc.id,
        message: `${name(calc)} uses the same source twice. Pick each field once.`,
      });
    for (const id of ids) {
      const source = byId.get(id);
      if (!source) {
        issues.push({
          blockId: calc.id,
          message: `${name(calc)} calculates from a field that no longer exists. Remove it or pick another field.`,
        });
      } else if (id === calc.id) {
        issues.push({
          blockId: calc.id,
          message: `${name(calc)} calculates from itself. Pick other fields.`,
        });
      } else if (!isCalculationSource(source)) {
        issues.push({
          blockId: calc.id,
          message: `${name(calc)} calculates from ${name(source)}, which has no number to calculate with. Pick a number, slider, price, rating, or calculation field.`,
        });
      }
    }
  }

  // Cycles between calculations (A from B, B from A): evaluation
  // terminates with no value, but the pair can never mean anything, so
  // the save is blocked. Same DFS shape as the conditions cycle check.
  const edges = new Map<string, string[]>();
  for (const calc of calcs) {
    const targets = (calc.calculation?.source_ids ?? []).filter(
      (id) => id !== calc.id && byId.get(id)?.type === "calculation",
    );
    if (targets.length) edges.set(calc.id, targets);
  }
  const reported = new Set<string>();
  const state = new Map<string, "open" | "done">();
  const stack: string[] = [];
  const visit = (id: string) => {
    state.set(id, "open");
    stack.push(id);
    for (const next of edges.get(id) ?? []) {
      if (state.get(next) === "open") {
        const cycle = stack.slice(stack.indexOf(next)).concat(next);
        const key = [...new Set(cycle)].sort().join("|");
        if (!reported.has(key)) {
          reported.add(key);
          const path = cycle.map((cid) => name(byId.get(cid)!)).join(" uses ");
          issues.push({
            blockId: cycle[0],
            message: `Calculations loop: ${path}. Break the loop so each result can be figured.`,
          });
        }
      } else if (!state.has(next)) {
        visit(next);
      }
    }
    stack.pop();
    state.set(id, "done");
  };
  for (const id of edges.keys()) if (!state.has(id)) visit(id);

  return issues;
}
