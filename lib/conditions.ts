import type { Block, BlockCondition, ConditionOperator } from "@/lib/types";
import { sliderAnswerString, sliderAnswerValue } from "@/lib/slider";

/**
 * Conditional logic engine (P0-8, BACKEND-PARITY.md item 8; audit §3).
 *
 * ONE engine, used identically by the builder's condition editor
 * (operator lists + source eligibility), the group-buy renderer
 * (components/PublicOrderForm.tsx), the storefront checkout renderer
 * (components/CheckoutForm.tsx, which also powers preview through the
 * same components), save validation (lib/save-validation.ts), and the
 * server submit route (app/api/submit/route.ts). If visibility is ever
 * computed anywhere else, it is a bug.
 *
 * Model: a block may carry `conditions` ("Show when ALL/ANY of these
 * are true"). A condition reads another block's ANSWER (the same
 * `answers` record the renderers keep and the submit route receives).
 * Conditions never read another block's VISIBILITY, so evaluation is a
 * fixed-point over values: a hidden block's answer counts as empty for
 * every other block's conditions ("its value does not count"). That is
 * what keeps chains sane (A hides B, and C's condition on B then sees B
 * as empty) and keeps client and server in agreement, because both run
 * this exact computation over the submitted answers.
 *
 * Empty-value semantics: a source answer is empty when it is missing,
 * a blank/whitespace-only string, or an empty array. Against an empty
 * source, ONLY `is_empty` is true; every value comparison (equals,
 * not_equals, contains, is, includes_any, the numeric comparisons) is
 * false, and `is_not_empty` is false. The toggle operators are the one
 * exception by design: an unchecked confirmation is a real state, so
 * `is_not_checked` is true whenever the answer is not "yes".
 *
 * Text comparisons (equals / contains / is / includes_any / ...) trim
 * and compare case-insensitively: buyers type like humans, and a seller
 * writing "wholesale" should not miss "Wholesale".
 *
 * Degradation: a condition whose source block no longer exists, whose
 * source cannot be a condition source, whose operator does not fit the
 * source type, or that points at its own block evaluates FALSE (not
 * met). Save validation flags each of those so the seller can fix them;
 * evaluation itself never throws.
 */

export type AnswerValue = string | string[];
export type AnswerMap = Record<string, AnswerValue>;

/** The value families a condition source can belong to. */
export type ConditionSourceKind = "text" | "number" | "choice" | "multi" | "toggle";

export interface ConditionOperatorSpec {
  value: ConditionOperator;
  label: string;
  /** True when the operator compares against a seller-entered value. */
  needsValue: boolean;
}

const NO_VALUE = (
  value: ConditionOperator,
  label: string,
): ConditionOperatorSpec => ({ value, label, needsValue: false });
const WITH_VALUE = (
  value: ConditionOperator,
  label: string,
): ConditionOperatorSpec => ({ value, label, needsValue: true });

/** The operator set per source kind. Defined once, here, only. */
export const CONDITION_OPERATORS: Record<ConditionSourceKind, ConditionOperatorSpec[]> = {
  text: [
    WITH_VALUE("equals", "equals"),
    WITH_VALUE("not_equals", "does not equal"),
    WITH_VALUE("contains", "contains"),
    WITH_VALUE("starts_with", "starts with"),
    WITH_VALUE("ends_with", "ends with"),
    NO_VALUE("is_empty", "is empty"),
    NO_VALUE("is_not_empty", "is not empty"),
  ],
  number: [
    WITH_VALUE("equals", "equals"),
    WITH_VALUE("not_equals", "does not equal"),
    WITH_VALUE("greater_than", "is greater than"),
    WITH_VALUE("less_than", "is less than"),
    WITH_VALUE("greater_or_equal", "is at least"),
    WITH_VALUE("less_or_equal", "is at most"),
    NO_VALUE("is_empty", "is empty"),
    NO_VALUE("is_not_empty", "is not empty"),
  ],
  choice: [
    WITH_VALUE("is", "is"),
    WITH_VALUE("is_not", "is not"),
    NO_VALUE("is_empty", "is empty"),
    NO_VALUE("is_not_empty", "is not empty"),
  ],
  multi: [
    WITH_VALUE("includes_any", "includes"),
    NO_VALUE("is_empty", "is empty"),
    NO_VALUE("is_not_empty", "is not empty"),
  ],
  toggle: [
    NO_VALUE("is_checked", "is checked"),
    NO_VALUE("is_not_checked", "is not checked"),
  ],
};

/**
 * The source family for a block, or null when the block's answer can
 * never drive a condition (singletons and read-only panels hold no
 * per-buyer answer). Field blocks map by type; the confirmation block
 * is the toggle (its answer is "yes" when checked).
 */
export function conditionSourceKind(block: Block): ConditionSourceKind | null {
  switch (block.type) {
    case "short_text":
    case "long_text":
    case "email":
    case "phone":
      return "text";
    case "number":
    case "price": // a currency amount compares numerically (P1-9)
    case "rating": // a 1-5 star pick compares numerically (P1-9)
    case "slider": // a thumb position compares numerically (tranche 2)
    case "calculation": // the computed result compares numerically (tranche 2)
      return "number";
    case "file_upload":
      // The answer is a storage path; only the empty/not-empty operators
      // are meaningful, but they ride the text family like other strings.
      return "text";
    case "hidden":
      // The seller-set value (or the URL parameter it captured) is a
      // plain string; the classic use is "?audience=wholesale" showing
      // wholesale-only blocks.
      return "text";
    case "dropdown":
    case "radio":
    case "poll": // one pick from the option list (tranche 2)
      return "choice";
    case "date":
    case "time":
      // ISO strings ("2026-12-25", "14:30") compare exactly with the
      // choice family's is / is not; the audit's after/before operators
      // are not in our vocabulary, so date/time ride "choice".
      return "choice";
    case "checkboxes":
    case "multi_select": // Multiple Choice: the answer is a list (tranche 2)
      return "multi";
    case "image_choice":
      // Single-pick image cards answer like a radio; multi-pick like
      // checkboxes. The recorded values are the option labels.
      return block.allow_multiple ? "multi" : "choice";
    case "confirmation":
    case "agreement":
      // Agreement's block answer is "yes" only when every item is
      // checked (see agreementAllChecked in lib/types.ts).
      return "toggle";
    default:
      return null;
  }
}

/**
 * The values a choice/multi condition may compare against for a source:
 * the block's option list, or an Image Choice block's option labels.
 */
export function sourceOptionValues(block: Block): string[] {
  if (block.type === "image_choice")
    return (block.image_options ?? []).map((o) => o.label).filter(Boolean);
  return (block.options ?? []).filter(Boolean);
}

/** The operator spec for an operator on a source kind, or null if it does not fit. */
export function operatorSpec(
  kind: ConditionSourceKind,
  operator: ConditionOperator,
): ConditionOperatorSpec | null {
  return CONDITION_OPERATORS[kind].find((o) => o.value === operator) ?? null;
}

// ------------------------------------------------------------- primitives
export function isEmptyAnswer(value: AnswerValue | undefined): boolean {
  if (value == null) return true;
  if (Array.isArray(value)) return value.length === 0;
  return value.trim() === "";
}

function asText(value: AnswerValue | undefined): string {
  if (value == null || Array.isArray(value)) return "";
  return value;
}

function asList(value: AnswerValue | undefined): string[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function eqText(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Evaluate one condition against an answers map. `source` is the block
 * the condition points at (undefined when it was deleted). Never throws.
 */
export function evaluateCondition(
  cond: BlockCondition,
  source: Block | undefined,
  values: AnswerMap,
): boolean {
  if (!source) return false; // deleted source: not met
  const kind = conditionSourceKind(source);
  if (!kind) return false; // source holds no answer: not met
  const spec = operatorSpec(kind, cond.operator);
  if (!spec) return false; // operator does not fit the source type

  const raw = values[cond.source_id];

  // Toggle sources: checked-ness is a state, not a value comparison.
  if (kind === "toggle") {
    const checked = raw === "yes";
    return cond.operator === "is_checked" ? checked : !checked;
  }

  if (cond.operator === "is_empty") return isEmptyAnswer(raw);
  if (cond.operator === "is_not_empty") return !isEmptyAnswer(raw);

  // Every remaining operator compares values; an empty source meets none.
  if (isEmptyAnswer(raw)) return false;
  const wanted = (cond.value ?? "").trim();
  if (spec.needsValue && wanted === "") return false;

  switch (kind) {
    case "text": {
      const text = asText(raw);
      const lower = text.toLowerCase();
      const needle = wanted.toLowerCase();
      switch (cond.operator) {
        case "equals":
          return eqText(text, wanted);
        case "not_equals":
          return !eqText(text, wanted);
        case "contains":
          return lower.includes(needle);
        case "starts_with":
          return lower.startsWith(needle);
        case "ends_with":
          return lower.endsWith(needle);
        default:
          return false;
      }
    }
    case "number": {
      const a = Number.parseFloat(asText(raw));
      const b = Number.parseFloat(wanted);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
      switch (cond.operator) {
        case "equals":
          return a === b;
        case "not_equals":
          return a !== b;
        case "greater_than":
          return a > b;
        case "less_than":
          return a < b;
        case "greater_or_equal":
          return a >= b;
        case "less_or_equal":
          return a <= b;
        default:
          return false;
      }
    }
    case "choice": {
      const text = asText(raw);
      if (cond.operator === "is") return eqText(text, wanted);
      if (cond.operator === "is_not") return !eqText(text, wanted);
      return false;
    }
    case "multi": {
      if (cond.operator === "includes_any")
        return asList(raw).some((v) => eqText(v, wanted));
      return false;
    }
    default:
      return false;
  }
}

/**
 * Does this block's condition set pass against the given answers?
 * A block with no conditions always passes. A self-referencing
 * condition never passes (save validation blocks the save first; this
 * is the defensive evaluation rule).
 */
export function blockConditionsPass(
  block: Block,
  blocksById: Map<string, Block>,
  values: AnswerMap,
): boolean {
  const set = block.conditions;
  if (!set || !set.conditions || set.conditions.length === 0) return true;
  const results = set.conditions.map((cond) =>
    cond.source_id === block.id
      ? false
      : evaluateCondition(cond, blocksById.get(cond.source_id), values),
  );
  return set.combine === "any" ? results.some(Boolean) : results.every(Boolean);
}

function answersRestrictedTo(
  answers: AnswerMap,
  keep: Set<string>,
): AnswerMap {
  const out: AnswerMap = {};
  for (const [key, value] of Object.entries(answers)) {
    if (keep.has(key)) out[key] = value;
  }
  return out;
}

/**
 * The set of block ids visible for these answers. Fixed-point: start
 * with everything visible, then repeatedly drop blocks whose conditions
 * fail against the answers of the still-visible blocks, until stable
 * (bounded rounds; the iteration order is the block order, so the
 * result is deterministic). A hidden block's answer counts as empty
 * for every other block's conditions.
 */
export function visibleBlockIds(blocks: Block[], answers: AnswerMap): Set<string> {
  const blocksById = new Map(blocks.map((b) => [b.id, b]));
  let visible = new Set(blocks.map((b) => b.id));
  const maxRounds = blocks.length + 2;
  for (let round = 0; round < maxRounds; round++) {
    const effective = answersRestrictedTo(answers, visible);
    const next = new Set<string>();
    for (const block of blocks) {
      if (blockConditionsPass(block, blocksById, effective)) next.add(block.id);
    }
    const stable =
      next.size === visible.size && [...next].every((id) => visible.has(id));
    visible = next;
    if (stable) break;
  }
  return visible;
}

/** Convenience: is this one block visible for these answers? */
export function isBlockVisible(
  blocks: Block[],
  blockId: string,
  answers: AnswerMap,
): boolean {
  return visibleBlockIds(blocks, answers).has(blockId);
}

/**
 * The answers that count: entries for hidden blocks removed (their
 * values must not validate, price, or persist). Keys that are not block
 * ids on this form pass through untouched, with one exception: a key
 * of the form "<blockId>__<part>" belongs to that block (Agreement
 * item consents, see agreementItemAnswerKey) and is pruned with it.
 */
export function effectiveAnswers(blocks: Block[], answers: AnswerMap): AnswerMap {
  const visible = visibleBlockIds(blocks, answers);
  const hiddenIds = new Set(
    blocks.filter((b) => !visible.has(b.id)).map((b) => b.id),
  );
  if (hiddenIds.size === 0) return answers;
  const out: AnswerMap = {};
  for (const [key, value] of Object.entries(answers)) {
    if (hiddenIds.has(key)) continue;
    const sep = key.indexOf("__");
    if (sep > 0 && hiddenIds.has(key.slice(0, sep))) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Seller-set defaults (P1-9, extended tranche 2): some fields carry a
 * value the buyer sees (or, for Hidden fields, never sees) before
 * touching anything:
 *
 * - price: the seller preset (default_value), shown prefilled.
 * - date / time: the seller default (default_value), shown prefilled.
 * - slider: the configured start value, where the thumb rests.
 * - hidden: the fixed value (hidden_value). The renderers first fill
 *   the URL-parameter value when the buyer's link carries it; this
 *   fill is the fallback for when no value arrived at all, which is
 *   exactly the parity doc's "URL parameter, else default" rule.
 *
 * This fills a default into the answers a submit actually sends when
 * the buyer never touched the field, so what the buyer saw is what the
 * order records. Only visible blocks are filled (call after
 * effectiveAnswers-style pruning, or pass the raw answers and let
 * visibility be recomputed here). None of these values enter pricing:
 * lib/pricing.ts does not read answers at all.
 */
export function withFieldDefaults(blocks: Block[], answers: AnswerMap): AnswerMap {
  const visible = visibleBlockIds(blocks, answers);
  let out = answers;
  const fill = (block: Block, value: string) => {
    const current = out[block.id];
    if (current == null || current === "") {
      if (out === answers) out = { ...answers };
      out[block.id] = value;
    }
  };
  for (const block of blocks) {
    if (!visible.has(block.id)) continue;
    switch (block.type) {
      case "price":
      case "date":
      case "time": {
        const preset = block.default_value?.trim();
        if (preset) fill(block, preset);
        break;
      }
      case "slider":
        // The resting thumb position, snapped and clamped by the same
        // spec the renderers display (lib/slider.ts).
        fill(block, sliderAnswerString(sliderAnswerValue(block, undefined)));
        break;
      case "hidden": {
        const fixed = block.hidden_value?.trim();
        if (fixed) fill(block, fixed);
        break;
      }
      default:
        break;
    }
  }
  return out;
}

// ------------------------------------------------------------ validation
export interface ConditionIssue {
  blockId: string;
  message: string;
}

/**
 * Structural problems with a form's conditions, for save validation:
 * deleted sources, non-source sources, self-reference, reference
 * cycles, operators that do not fit the source, missing compare values,
 * and compare values that are no longer among a choice source's
 * options. `labelOf` names a block for messages.
 */
export function conditionIssues(
  blocks: Block[],
  labelOf: (block: Block) => string,
): ConditionIssue[] {
  const issues: ConditionIssue[] = [];
  const blocksById = new Map(blocks.map((b) => [b.id, b]));
  const name = (b: Block) => `"${labelOf(b)}"`;

  for (const block of blocks) {
    const set = block.conditions;
    if (!set || !set.conditions) continue;
    for (const cond of set.conditions) {
      if (cond.source_id === block.id) {
        issues.push({
          blockId: block.id,
          message: `${name(block)} has a condition on itself. A block can't depend on its own answer; pick a different field.`,
        });
        continue;
      }
      const source = blocksById.get(cond.source_id);
      if (!source) {
        issues.push({
          blockId: block.id,
          message: `${name(block)} has a condition on a field that no longer exists. Remove the condition or pick another field.`,
        });
        continue;
      }
      const kind = conditionSourceKind(source);
      if (!kind) {
        issues.push({
          blockId: block.id,
          message: `${name(block)} has a condition on ${name(source)}, which has no answer to check. Pick a question or confirmation field instead.`,
        });
        continue;
      }
      const spec = operatorSpec(kind, cond.operator);
      if (!spec) {
        issues.push({
          blockId: block.id,
          message: `${name(block)} has a condition with an operator that doesn't fit ${name(source)}. Pick an operator for that field type.`,
        });
        continue;
      }
      if (spec.needsValue) {
        const value = (cond.value ?? "").trim();
        if (!value) {
          issues.push({
            blockId: block.id,
            message: `${name(block)} has a condition on ${name(source)} with nothing to compare against. Enter a value.`,
          });
        } else if (
          (kind === "choice" || kind === "multi") &&
          sourceOptionValues(source).length > 0 &&
          !sourceOptionValues(source).some((o) => eqText(o, value))
        ) {
          issues.push({
            blockId: block.id,
            message: `${name(block)} compares ${name(source)} to "${value}", which is no longer one of its choices. Pick a current choice.`,
          });
        }
      }
    }
  }

  // Reference cycles (A shows when B..., B shows when A...): evaluation
  // terminates, but the pair can never settle into a sensible state, so
  // the save is blocked. Report each distinct cycle once, by its path.
  const edges = new Map<string, string[]>();
  for (const block of blocks) {
    const targets = (block.conditions?.conditions ?? [])
      .map((c) => c.source_id)
      .filter((id) => id !== block.id && blocksById.has(id));
    if (targets.length) edges.set(block.id, targets);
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
          const path = cycle
            .map((cid) => name(blocksById.get(cid)!))
            .join(" depends on ");
          issues.push({
            blockId: cycle[0],
            message: `Conditional logic loops: ${path}. Break the loop so the form can decide what to show.`,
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
