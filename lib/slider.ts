import type { Block } from "@/lib/types";

/**
 * Slider field math (P1-9 tranche 2; BACKEND-PARITY.md item 9, audit
 * §3). The documented reference settings are Min / Max / Step / Start
 * Value / a show-value toggle; they ride on the block as slider_min /
 * slider_max / slider_step / slider_start / slider_show_value.
 *
 * One shared resolution, used by the builder editor, both renderers,
 * and save validation, so a stored config means the same thing
 * everywhere: absent or malformed pieces fall back (min 0, max 100,
 * step 1, start = min, value shown), a max at or below the min widens
 * to min + step, and every value the buyer can land on is snapped to
 * the step grid and clamped into [min, max]. The answer rides in the
 * answers record as the plain number string, like the number field.
 */

export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  /** Where the thumb rests before the buyer touches the field. */
  start: number;
  showValue: boolean;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** The effective slider configuration for a block. Never throws. */
export function sliderSpec(block: Block): SliderSpec {
  const min = finiteOr(block.slider_min, 0);
  const stepRaw = finiteOr(block.slider_step, 1);
  const step = stepRaw > 0 ? stepRaw : 1;
  let max = finiteOr(block.slider_max, 100);
  if (max <= min) max = min + step;
  const spec: SliderSpec = {
    min,
    max,
    step,
    start: min,
    showValue: block.slider_show_value !== false,
  };
  spec.start = clampSliderValue(spec, finiteOr(block.slider_start, min));
  return spec;
}

/** Snap a value to the step grid and clamp it into [min, max]. */
export function clampSliderValue(spec: SliderSpec, value: number): number {
  if (!Number.isFinite(value)) return spec.min;
  const snapped = spec.min + Math.round((value - spec.min) / spec.step) * spec.step;
  const clamped = Math.min(spec.max, Math.max(spec.min, snapped));
  // Kill float dust from the snap (0.30000000000000004) without rounding
  // away legitimate step precision.
  return Number(clamped.toFixed(10));
}

/**
 * The value a slider shows/records for these answers: the buyer's pick
 * when it parses, else the configured start value. A slider therefore
 * always has a value (the thumb rests somewhere), which is why a
 * required slider is satisfied by its start value at submit.
 */
export function sliderAnswerValue(block: Block, raw: string | string[] | undefined): number {
  const spec = sliderSpec(block);
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed)) return clampSliderValue(spec, parsed);
  }
  return spec.start;
}

/** The canonical answer string for a slider value. */
export function sliderAnswerString(value: number): string {
  return String(Number(value.toFixed(10)));
}
