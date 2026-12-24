"use client";

import { useEffect, useRef, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { THEME_PRESETS } from "@/lib/themes";
import {
  COUPON_TEMPLATES,
  describeCoupon,
  generateCouponCode,
  newCouponFields,
} from "@/lib/coupons";
import { priceOrder } from "@/lib/pricing";
import { CONDITION_OPERATORS, conditionSourceKind, sourceOptionValues } from "@/lib/conditions";
import { calculationFormulaText, isCalculationSource } from "@/lib/calculations";
import { STYLE_FONT_GROUPS, blockStyleCss } from "@/lib/block-style";
import {
  COUNTDOWN_TIMEZONES,
  chicagoDateTime,
  chicagoInstantMs,
  countdownTargetMs,
} from "@/lib/countdown";
import { CountdownBlock } from "@/components/form-ui";
import { exceedsDragThreshold, pointerDropIndex } from "@/lib/pointer-drag";
import {
  CONTENT_BLOCK_TYPES,
  DEFAULT_FORM_SALE,
  DEFAULT_PRODUCT_TAGS,
  DEFAULT_VARIANT_BULK_TIER,
  FIELD_BLOCK_TYPES,
  PAYMENT_ADJUSTMENT_OPTIONS,
  PAYMENT_LOGO_OPTIONS,
  PAYMENT_METHOD_TYPES,
  PRODUCT_BULK_KIND_OPTIONS,
  SINGLETON_BLOCKS,
  VARIANT_BULK_KIND_OPTIONS,
  copyPaymentMethodForForm,
  isSavedPaymentDuplicate,
  methodConfirmation,
  productTierKind,
  resolveProductDisplay,
  uid,
  variantLowStock,
  variantPublished,
  type Block,
  type BlockStyle,
  type BlockCondition,
  type BlockConditions,
  type BlockType,
  type ConditionOperator,
  type Coupon,
  type CouponKind,
  type CouponShippingDiscountKind,
  formatMoney,
  type FormSale,
  type FormTheme,
  type PaymentAdjustmentKind,
  type PaymentLogoChoice,
  type PaymentMethod,
  type PaymentMethodType,
  type Product,
  type ProductBulkTierKind,
  type ProductDisplaySettings,
  type ProductVariant,
  type PricingTier,
  type Promotion,
  type ResolvedProductDisplay,
  type SaleQuantityTier,
  type SaleSubtotalTier,
  type ShippingOption,
  type VariantBulkTier,
  type VariantCoa,
} from "@/lib/types";

export type ProductDraft = Omit<Product, "id" | "form_id"> & { id?: string };
export type ShippingDraft = Omit<ShippingOption, "id" | "form_id"> & { id?: string };
export type CouponDraft = Omit<Coupon, "id" | "form_id"> & { id?: string };
export type PromoDraft = Omit<Promotion, "id" | "form_id"> & { id?: string };

export const inputCls = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm";
export const labelCls = "block text-sm font-medium";
export const sectionCls = "rounded-xl bg-white p-5 shadow-sm";
export const addBtnCls =
  "rounded-lg bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-700";

export function MoneyInput({
  cents,
  onChange,
  placeholder,
}: {
  cents: number | null;
  onChange: (cents: number | null) => void;
  placeholder?: string;
}) {
  return (
    <input
      type="number"
      min="0"
      step="0.01"
      value={cents == null ? "" : cents / 100}
      placeholder={placeholder}
      onChange={(e) =>
        onChange(e.target.value === "" ? null : Math.round(Number(e.target.value) * 100))
      }
      className={inputCls}
    />
  );
}

// ------------------------------------------------------- conditional logic
const condSelectCls =
  "rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm";

/**
 * CONDITIONAL LOGIC editor (P0-8, audit §3): every block's properties
 * carry this section: "Show when ALL/ANY of these are true", + Add
 * condition. Sources are the form's OTHER answer-bearing blocks (never
 * the block itself), operators come from the shared engine
 * (lib/conditions.ts) for the source's type, and choice sources offer
 * their options as the compare value. Save validation blocks
 * self-reference, loops, deleted sources, and stale values; the rows
 * here still render those states readably so the seller can fix them.
 */
export function ConditionsEditor({
  block,
  blocks,
  update,
}: {
  block: Block;
  blocks: Block[];
  update: (id: string, patch: Partial<Block>) => void;
}) {
  const sources = blocks.filter(
    (b) => b.id !== block.id && conditionSourceKind(b) != null,
  );
  const set = block.conditions ?? null;
  const rows: BlockCondition[] = set?.conditions ?? [];

  function saveRows(nextRows: BlockCondition[], combine: BlockConditions["combine"] = set?.combine ?? "all") {
    update(block.id, {
      conditions: nextRows.length === 0 ? null : { combine, conditions: nextRows },
    });
  }
  function addCondition() {
    const source = sources[0];
    if (!source) return;
    const kind = conditionSourceKind(source);
    if (!kind) return;
    saveRows([
      ...rows,
      { source_id: source.id, operator: CONDITION_OPERATORS[kind][0].value, value: "" },
    ]);
  }
  function patchRow(idx: number, patch: Partial<BlockCondition>) {
    saveRows(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }
  function changeSource(idx: number, sourceId: string) {
    const source = blocks.find((b) => b.id === sourceId);
    const kind = source ? conditionSourceKind(source) : null;
    if (!source || !kind) return;
    patchRow(idx, {
      source_id: sourceId,
      operator: CONDITION_OPERATORS[kind][0].value,
      value: "",
    });
  }

  return (
    <div className="mt-4 border-t border-neutral-200 pt-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
        Conditional logic
      </p>
      {sources.length === 0 && rows.length === 0 ? (
        <p className="mt-1 text-xs text-neutral-500">
          Conditions check another field&apos;s answer. Add a question or a
          confirmation block to this form first.
        </p>
      ) : (
        <>
          {rows.length > 0 && (
            <label className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              Show when
              <select
                value={set?.combine ?? "all"}
                onChange={(e) =>
                  saveRows(rows, e.target.value as BlockConditions["combine"])
                }
                className={condSelectCls}
              >
                <option value="all">ALL</option>
                <option value="any">ANY</option>
              </select>
              of these are true
            </label>
          )}
          {rows.map((row, idx) => {
            const source = blocks.find((b) => b.id === row.source_id);
            const kind = source ? conditionSourceKind(source) : null;
            const specs = kind ? CONDITION_OPERATORS[kind] : [];
            const spec = specs.find((s) => s.value === row.operator) ?? null;
            const sourceOptions = source ? sourceOptionValues(source) : [];
            const sourceInList = sources.some((b) => b.id === row.source_id);
            return (
              <div key={idx} className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  value={row.source_id}
                  onChange={(e) => changeSource(idx, e.target.value)}
                  className={condSelectCls}
                  aria-label="Condition field"
                >
                  {!source && <option value={row.source_id}>(deleted field)</option>}
                  {source && !sourceInList && (
                    <option value={row.source_id}>
                      {source.label?.trim() || BLOCK_LABELS[source.type]} (this block)
                    </option>
                  )}
                  {sources.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label?.trim() || BLOCK_LABELS[b.type]}
                    </option>
                  ))}
                </select>
                <select
                  value={row.operator}
                  onChange={(e) =>
                    patchRow(idx, { operator: e.target.value as ConditionOperator })
                  }
                  className={condSelectCls}
                  aria-label="Condition operator"
                >
                  {specs.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                  {!spec && <option value={row.operator}>{row.operator}</option>}
                </select>
                {spec?.needsValue &&
                  (sourceOptions.length > 0 ? (
                    <select
                      value={row.value ?? ""}
                      onChange={(e) => patchRow(idx, { value: e.target.value })}
                      className={condSelectCls}
                      aria-label="Condition value"
                    >
                      <option value="">Choose...</option>
                      {sourceOptions.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                      {row.value && !sourceOptions.includes(row.value) && (
                        <option value={row.value}>{row.value} (removed)</option>
                      )}
                    </select>
                  ) : (
                    <input
                      type={kind === "number" ? "number" : "text"}
                      value={row.value ?? ""}
                      onChange={(e) => patchRow(idx, { value: e.target.value })}
                      placeholder="Value"
                      className={`${condSelectCls} w-36`}
                      aria-label="Condition value"
                    />
                  ))}
                <button
                  onClick={() => saveRows(rows.filter((_, i) => i !== idx))}
                  className="px-1 text-sm font-medium text-red-600"
                >
                  Remove
                </button>
              </div>
            );
          })}
          <button
            onClick={addCondition}
            disabled={sources.length === 0}
            className="mt-2 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
          >
            + Add condition
          </button>
          {rows.length > 0 && (
            <p className="mt-1 text-xs text-neutral-500">
              While the conditions don&apos;t pass, this block is hidden: buyers
              aren&apos;t asked for it, it isn&apos;t required, and its answer
              doesn&apos;t count.
            </p>
          )}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------- STYLE panel
/**
 * The shared STYLE panel (P1-9; audit §3): the same controls on every
 * text-bearing block. Values write straight onto block.style; a field
 * left at its default stays ABSENT from the object, so clearing the
 * panel returns the block to theme defaults exactly. A live preview line
 * under the controls renders the block's own label/heading through the
 * same blockStyleCss() the buyer renderers use.
 */
export function StyleEditor({
  block,
  update,
}: {
  block: Block;
  update: (id: string, patch: Partial<Block>) => void;
}) {
  const style: BlockStyle = block.style ?? {};
  const set = (patch: Partial<BlockStyle>) => {
    const next: BlockStyle = { ...style, ...patch };
    for (const k of Object.keys(next) as (keyof BlockStyle)[]) {
      if (next[k] === undefined || next[k] === "" || next[k] === null) delete next[k];
    }
    update(block.id, { style: Object.keys(next).length ? next : null });
  };
  const num = (v: string) => (v === "" ? undefined : Number(v));
  const previewText =
    block.label?.trim() || block.heading?.trim() || block.text?.trim() || "Style preview";

  return (
    <div className="mt-3 rounded-lg border border-neutral-200 bg-white p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Style</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <label className={labelCls}>
          Font
          <select
            value={style.font ?? ""}
            onChange={(e) => set({ font: e.target.value || undefined })}
            className={inputCls}
          >
            <option value="">Default (form theme)</option>
            {STYLE_FONT_GROUPS.map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.fonts.map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className={labelCls}>
          Text size (10-64)
          <input
            type="number"
            min={10}
            max={64}
            value={style.font_size ?? ""}
            onChange={(e) => set({ font_size: num(e.target.value) })}
            className={inputCls}
            placeholder="Default"
          />
        </label>
        <label className={labelCls}>
          Weight
          <select
            value={style.bold ? "bold" : "default"}
            onChange={(e) => set({ bold: e.target.value === "bold" ? true : undefined })}
            className={inputCls}
          >
            <option value="default">Default</option>
            <option value="bold">Bold</option>
          </select>
        </label>
        <label className={labelCls}>
          Alignment
          <select
            value={style.align ?? ""}
            onChange={(e) =>
              set({ align: (e.target.value || undefined) as BlockStyle["align"] })
            }
            className={inputCls}
          >
            <option value="">Default</option>
            <option value="left">Left</option>
            <option value="center">Center</option>
            <option value="right">Right</option>
          </select>
        </label>
        <label className={labelCls}>
          Letter spacing (px)
          <input
            type="number"
            step="0.5"
            value={style.letter_spacing ?? ""}
            onChange={(e) => set({ letter_spacing: num(e.target.value) })}
            className={inputCls}
            placeholder="Default"
          />
        </label>
        <label className={labelCls}>
          Line height
          <input
            type="number"
            step="0.1"
            min="0.8"
            max="3"
            value={style.line_height ?? ""}
            onChange={(e) => set({ line_height: num(e.target.value) })}
            className={inputCls}
            placeholder="Default"
          />
        </label>
        <label className={labelCls}>
          Font color
          <span className="mt-1 flex items-center gap-2">
            <input
              type="color"
              value={style.color ?? "#333333"}
              onChange={(e) => set({ color: e.target.value })}
              className="h-9 w-12 shrink-0 cursor-pointer rounded border border-neutral-300 bg-white p-0.5"
            />
            <input
              value={style.color ?? ""}
              onChange={(e) => set({ color: e.target.value || undefined })}
              className={inputCls}
              placeholder="#333333"
            />
          </span>
        </label>
        <label className={labelCls}>
          Background
          <span className="mt-1 flex items-center gap-2">
            <input
              type="color"
              value={style.background ?? "#ffffff"}
              onChange={(e) => set({ background: e.target.value })}
              className="h-9 w-12 shrink-0 cursor-pointer rounded border border-neutral-300 bg-white p-0.5"
            />
            <input
              value={style.background ?? ""}
              onChange={(e) => set({ background: e.target.value || undefined })}
              className={inputCls}
              placeholder="#ffffff"
            />
          </span>
        </label>
        <label className={labelCls}>
          Decoration
          <select
            value={style.decoration ?? "none"}
            onChange={(e) =>
              set({
                decoration:
                  e.target.value === "none"
                    ? undefined
                    : (e.target.value as BlockStyle["decoration"]),
              })
            }
            className={inputCls}
          >
            <option value="none">None</option>
            <option value="underline">Underline</option>
            <option value="strikethrough">Strikethrough</option>
            <option value="italic">Italic</option>
          </select>
        </label>
        <label className={labelCls}>
          Opacity ({style.opacity ?? 100}%)
          <input
            type="range"
            min={0}
            max={100}
            value={style.opacity ?? 100}
            onChange={(e) =>
              set({ opacity: Number(e.target.value) === 100 ? undefined : Number(e.target.value) })
            }
            className="mt-2 w-full"
          />
        </label>
      </div>
      <div className="mt-3 rounded-lg bg-neutral-50 px-3 py-2" style={blockStyleCss(block.style)}>
        {previewText}
      </div>
      {block.style && (
        <button
          type="button"
          onClick={() => update(block.id, { style: null })}
          className="mt-2 text-xs font-medium text-red-600 underline"
        >
          Clear style
        </button>
      )}
    </div>
  );
}

/** Block types the shared STYLE panel applies to (P1-9). Tranche 2: the
 * display surfaces (heading, hyperlink, image, section, agreement) join;
 * hidden (never rendered), divider, and page_break stay unstyled. */
export const STYLEABLE_BLOCK_TYPES: string[] = [
  "form_header",
  "text_panel",
  "confirmation",
  "countdown",
  "heading",
  "hyperlink",
  "image",
  "section",
  "agreement",
  ...FIELD_BLOCK_TYPES.filter((t) => t !== "hidden"),
];

// ------------------------------------------------------------------- blocks
const BLOCK_LABELS: Record<BlockType, string> = {
  form_header: "Form header",
  products: "Product list",
  moq_progress: "MOQ progress bar",
  customer_info: "Customer info",
  address: "Shipping address",
  payment_instructions: "Payment instructions",
  payment_proof: "Payment proof upload",
  coupon: "Coupon code",
  short_text: "Short text question",
  long_text: "Long text question",
  dropdown: "Dropdown question",
  checkboxes: "Checkbox question",
  radio: "Multiple choice question",
  number: "Number question",
  email: "Email question",
  phone: "Phone question",
  price: "Price (Currency Amount)",
  rating: "Rating",
  file_upload: "File upload",
  date: "Date",
  time: "Time",
  slider: "Slider",
  multi_select: "Multiple Choice",
  image_choice: "Image Choice",
  hidden: "Hidden Field",
  calculation: "Calculation",
  poll: "Poll",
  confirmation: "Confirmation (consent checkbox)",
  text_panel: "Instructions panel",
  countdown: "Countdown timer",
  heading: "Heading",
  hyperlink: "Hyperlink",
  divider: "Divider",
  image: "Image",
  section: "Section",
  agreement: "Agreement",
  page_break: "Page Break (Add Page)",
};


/**
 * The full per-block editor (fields, style panel, conditions) for one
 * block, extracted from BlocksEditor so the rebuilt builder's
 * properties panels compose the exact same editors. Style and
 * conditional-logic sections ride at the bottom, as before.
 */
export function BlockEditorFields({
  block,
  blocks,
  update,
  userId,
  onError,
  savedPayments,
  onSavePaymentToAccount,
  uploadImage,
}: {
  block: Block;
  blocks: Block[];
  update: (id: string, patch: Partial<Block>) => void;
  userId?: string;
  onError?: (msg: string) => void;
  savedPayments?: PaymentMethod[];
  onSavePaymentToAccount?: (m: PaymentMethod) => void;
  uploadImage: (file: File, apply: (url: string) => void) => void;
}) {
  const uploadBlockImage = uploadImage;
  return (
<>
      {block.type === "form_header" && (
        <div className="mt-3 grid gap-3">
          <label className={labelCls}>
            Heading (blank = form title)
            <input value={block.heading ?? ""} onChange={(e) => update(block.id, { heading: e.target.value })} className={inputCls} />
          </label>
          <label className={labelCls}>
            Subheading
            <input value={block.subheading ?? ""} onChange={(e) => update(block.id, { subheading: e.target.value })} className={inputCls} />
          </label>
          <label className={labelCls}>
            Header image URL
            <input value={block.image_url ?? ""} onChange={(e) => update(block.id, { image_url: e.target.value })} className={inputCls} placeholder="https://..." />
          </label>
        </div>
      )}

      {block.type === "payment_instructions" && (
        <div className="mt-3 grid gap-3">
          <label className={labelCls}>
            Instructions (free text, shown above any payment methods below)
            <textarea value={block.text ?? ""} onChange={(e) => update(block.id, { text: e.target.value })} rows={3} className={inputCls} placeholder="Pay within 24 hours of ordering..." />
          </label>
          <PaymentMethodsEditor
            methods={block.methods ?? []}
            onChange={(methods) => update(block.id, { methods })}
            userId={userId}
            onError={onError}
            savedMethods={savedPayments}
            onImportSaved={(s) =>
              update(block.id, {
                methods: [...(block.methods ?? []), copyPaymentMethodForForm(s)],
              })
            }
            onSaveToAccount={onSavePaymentToAccount}
          />
        </div>
      )}

      {block.type === "confirmation" && (
        <div className="mt-3 grid gap-3">
          <label className={labelCls}>
            Short label (used in error messages and the orders dashboard)
            <input value={block.label ?? ""} onChange={(e) => update(block.id, { label: e.target.value })} className={inputCls} placeholder="e.g. Research use agreement" />
          </label>
          <label className={labelCls}>
            Confirmation text (shown next to the checkbox)
            <textarea value={block.text ?? ""} onChange={(e) => update(block.id, { text: e.target.value })} rows={3} className={inputCls} placeholder="I confirm these products are for laboratory research use only..." />
          </label>
          <p className="text-xs text-neutral-500">
            Always required: the order cannot be submitted until the buyer checks the box.
            The error reads &quot;Please confirm: &lt;short label&gt;&quot;.
          </p>
        </div>
      )}

      {block.type === "text_panel" && (
        <div className="mt-3 grid gap-3">
          <label className={labelCls}>
            Heading (optional)
            <input value={block.heading ?? ""} onChange={(e) => update(block.id, { heading: e.target.value })} className={inputCls} placeholder="Ordering instructions" />
          </label>
          <label className={labelCls}>
            Panel text (read-only for buyers)
            <textarea value={block.text ?? ""} onChange={(e) => update(block.id, { text: e.target.value })} rows={4} className={inputCls} placeholder="Order by Friday. Payment is due within 24 hours..." />
          </label>
        </div>
      )}

      {block.type === "countdown" && (
        <div className="mt-3 grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelCls}>
              Title
              <input value={block.heading ?? ""} onChange={(e) => update(block.id, { heading: e.target.value })} className={inputCls} placeholder="Sale ends in" />
            </label>
            <label className={labelCls}>
              Text
              <input value={block.text ?? ""} onChange={(e) => update(block.id, { text: e.target.value })} className={inputCls} placeholder="Order before the timer runs out" />
            </label>
            <label className={labelCls}>
              Target date
              <input type="date" value={block.target_date ?? ""} onChange={(e) => update(block.id, { target_date: e.target.value })} className={inputCls} />
            </label>
            <label className={labelCls}>
              Target time
              <input type="time" value={block.target_time ?? ""} onChange={(e) => update(block.id, { target_time: e.target.value })} className={inputCls} />
            </label>
            <label className={labelCls}>
              Time zone
              <select value={block.target_tz ?? "CT"} onChange={(e) => update(block.id, { target_tz: e.target.value })} className={inputCls}>
                {COUNTDOWN_TIMEZONES.map((tz) => (
                  <option key={tz.value} value={tz.value}>{tz.label}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
            <CountdownBlock
              title={block.heading || undefined}
              text={block.text || undefined}
              targetMs={countdownTargetMs(block.target_date, block.target_time, block.target_tz)}
            />
          </div>
          <p className="text-xs text-neutral-500">
            Buyers see four boxes (Days / Hours / Minutes / Seconds) counting down to the
            target in the chosen time zone. With no complete target set, the block shows
            &quot;Set a target date and time in the builder.&quot;
          </p>
        </div>
      )}

      {block.type === "heading" && (
        <div className="mt-3 grid gap-3">
          <label className={labelCls}>
            Heading text
            <input value={block.heading ?? ""} onChange={(e) => update(block.id, { heading: e.target.value })} className={inputCls} placeholder="Almost done" />
          </label>
          <label className={labelCls}>
            Smaller text under it (optional)
            <input value={block.text ?? ""} onChange={(e) => update(block.id, { text: e.target.value })} className={inputCls} />
          </label>
          <p className="text-xs text-neutral-500">Display only. Use the Style panel below to size, color, and align it.</p>
        </div>
      )}

      {block.type === "hyperlink" && (
        <div className="mt-3 grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelCls}>
              Link text
              <input value={block.link_text ?? ""} onChange={(e) => update(block.id, { link_text: e.target.value })} className={inputCls} placeholder="Read the FAQ" />
            </label>
            <label className={labelCls}>
              Presentation
              <select value={block.link_style ?? "link"} onChange={(e) => update(block.id, { link_style: e.target.value as Block["link_style"] })} className={inputCls}>
                <option value="link">Text link</option>
                <option value="button">Button</option>
              </select>
            </label>
          </div>
          <label className={labelCls}>
            URL
            <input value={block.link_url ?? ""} onChange={(e) => update(block.id, { link_url: e.target.value })} className={inputCls} placeholder="https://..." />
            <span className="mt-1 block text-xs font-normal text-neutral-500">Opens in a new tab when buyers click it.</span>
          </label>
        </div>
      )}

      {block.type === "divider" && (
        <p className="mt-2 text-sm text-neutral-500">A horizontal line that separates the blocks above and below it. Nothing to set.</p>
      )}

      {block.type === "image" && (
        <div className="mt-3 grid gap-3">
          <label className={labelCls}>
            Image URL
            <input value={block.image_url ?? ""} onChange={(e) => update(block.id, { image_url: e.target.value })} className={inputCls} placeholder="https://..." />
          </label>
          {userId && (
            <div>
              <label className="inline-block cursor-pointer rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50">
                Upload image
                <input
                  type="file" accept="image/*" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadBlockImage(f, (url) => update(block.id, { image_url: url })); e.target.value = ""; }}
                />
              </label>
              {block.image_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={block.image_url} alt="" className="mt-2 h-20 w-auto rounded border border-neutral-200 object-cover" />
              )}
            </div>
          )}
          <label className={labelCls}>
            Alt text (for screen readers)
            <input value={block.alt_text ?? ""} onChange={(e) => update(block.id, { alt_text: e.target.value })} className={inputCls} placeholder="What the image shows" />
          </label>
        </div>
      )}

      {block.type === "section" && (
        <div className="mt-3 grid gap-3">
          <label className={labelCls}>
            Section title
            <input value={block.heading ?? ""} onChange={(e) => update(block.id, { heading: e.target.value })} className={inputCls} placeholder="Your details" />
          </label>
          <label className={labelCls}>
            Description (optional)
            <textarea value={block.text ?? ""} onChange={(e) => update(block.id, { text: e.target.value })} rows={2} className={inputCls} />
          </label>
          <p className="text-xs text-neutral-500">
            A titled header that marks where a group of blocks starts. (The reference audit never opened this block&apos;s own settings, so title, description, and the Style panel are all it carries.)
          </p>
        </div>
      )}

      {block.type === "agreement" && (
        <div className="mt-3 grid gap-3">
          <label className={labelCls}>
            Short label (used in error messages and the orders dashboard)
            <input value={block.label ?? ""} onChange={(e) => update(block.id, { label: e.target.value })} className={inputCls} placeholder="e.g. Terms of sale" />
          </label>
          <label className={labelCls}>
            Heading (shown above the items)
            <input value={block.heading ?? ""} onChange={(e) => update(block.id, { heading: e.target.value })} className={inputCls} placeholder="Please review and agree" />
          </label>
          <div>
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Items</p>
              <button
                type="button"
                onClick={() => update(block.id, { agreement_items: [...(block.agreement_items ?? []), { id: uid(), text: "" }] })}
                className="text-sm font-medium text-emerald-700 underline"
              >
                Add item
              </button>
            </div>
            <div className="mt-2 space-y-2">
              {(block.agreement_items ?? []).map((item, itemIdx) => (
                <div key={item.id} className="flex items-start gap-2">
                  <div className="flex-1">
                    <textarea
                      value={item.text}
                      onChange={(e) => update(block.id, { agreement_items: (block.agreement_items ?? []).map((it, j) => (j === itemIdx ? { ...it, text: e.target.value } : it)) })}
                      rows={2}
                      className={inputCls}
                      placeholder="I agree that..."
                    />
                    <label className="mt-1 flex items-center gap-2 text-xs font-medium text-neutral-600">
                      <input
                        type="checkbox"
                        checked={Boolean(item.required)}
                        onChange={(e) => update(block.id, { agreement_items: (block.agreement_items ?? []).map((it, j) => (j === itemIdx ? { ...it, required: e.target.checked } : it)) })}
                        className="h-4 w-4"
                      />
                      Required: the order cannot be submitted until this is checked
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => update(block.id, { agreement_items: (block.agreement_items ?? []).filter((_, j) => j !== itemIdx) })}
                    className="px-1 pt-2 text-sm font-medium text-red-600"
                  >
                    Remove
                  </button>
                </div>
              ))}
              {(block.agreement_items ?? []).length === 0 && (
                <p className="text-xs text-neutral-500">No items yet. Add the statements buyers must agree to.</p>
              )}
            </div>
            <p className="mt-1 text-xs text-neutral-500">
              Every item is its own checkbox, recorded separately on the order. Only items you mark Required block the order; unmarked items are optional opt-ins (a mailing-list signup, say) the buyer may leave unchecked. For a single all-in-one consent, the Confirmation block still works as before.
            </p>
          </div>
        </div>
      )}

      {block.type === "page_break" && (
        <p className="mt-2 text-sm text-neutral-500">
          Everything below this break lands on the next page. Buyers move with Next / Previous, each page validates before they can advance, and the last page places the order. A page whose blocks are all hidden by conditions is skipped. Storefront checkout ignores page breaks.
        </p>
      )}

      {block.type === "payment_proof" && (
        <div className="mt-3 grid gap-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={Boolean(block.required)} onChange={(e) => update(block.id, { required: e.target.checked })} className="h-4 w-4" />
            Buyer must upload proof before ordering
          </label>
          <label className={labelCls}>
            Instructions
            <input value={block.instructions ?? ""} onChange={(e) => update(block.id, { instructions: e.target.value })} className={inputCls} placeholder="Upload a screenshot of your payment" />
          </label>
        </div>
      )}

      {(FIELD_BLOCK_TYPES as string[]).includes(block.type) && (
        <div className="mt-3 grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <input
              value={block.label ?? ""}
              onChange={(e) => update(block.id, { label: e.target.value })}
              className={`${inputCls} flex-1`}
              placeholder="Question label"
            />
            {block.type !== "hidden" && block.type !== "calculation" && (
              <label className="flex items-center gap-1 text-sm">
                <input type="checkbox" checked={Boolean(block.required)} onChange={(e) => update(block.id, { required: e.target.checked })} className="h-4 w-4" />
                Required
              </label>
            )}
          </div>
          {(block.type === "dropdown" || block.type === "checkboxes" || block.type === "radio" || block.type === "multi_select" || block.type === "poll") && (
            <label className={labelCls}>
              Options (one per line)
              <textarea
                value={(block.options ?? []).join("\n")}
                onChange={(e) => update(block.id, { options: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })}
                rows={3}
                className={inputCls}
              />
            </label>
          )}
          {block.type === "price" && (
            <label className={labelCls}>
              Preset amount (optional, buyer can change it)
              <input
                value={block.default_value ?? ""}
                onChange={(e) => update(block.id, { default_value: e.target.value.replace(/[^0-9.]/g, "") })}
                className={inputCls}
                placeholder="0.00"
                inputMode="decimal"
              />
              <span className="mt-1 block text-xs font-normal text-neutral-500">
                Reference amount only - it never adds to the order total or Profit &amp; Loss.
              </span>
            </label>
          )}
          {block.type === "file_upload" && (
            <p className="text-xs text-neutral-500">
              Buyers upload one image or PDF (max 25MB). The file is stored privately and
              appears as a link on the order. There are no type or size settings for this
              field.
            </p>
          )}
          {block.type === "rating" && (
            <p className="text-xs text-neutral-500">
              Buyers pick 1-5 stars. The pick is stored with the order like any other answer.
            </p>
          )}
          {block.type === "multi_select" && (
            <p className="text-xs text-neutral-500">
              Multiple Choice: buyers tick any number of the choices above; the order records the list they picked.
            </p>
          )}
          {block.type === "poll" && (
            <p className="text-xs text-neutral-500">
              Buyers pick one option; the pick is recorded on their order, and the Orders page shows simple per-option counts across orders.
            </p>
          )}
          {(block.type === "date" || block.type === "time") && (
            <label className={labelCls}>
              Default {block.type === "date" ? "date" : "time"} (optional, buyer can change it)
              <input
                type={block.type}
                value={block.default_value ?? ""}
                onChange={(e) => update(block.id, { default_value: e.target.value })}
                className={inputCls}
              />
            </label>
          )}
          {block.type === "slider" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelCls}>
                Minimum
                <input type="number" value={block.slider_min ?? ""} onChange={(e) => update(block.id, { slider_min: e.target.value === "" ? undefined : Number(e.target.value) })} className={inputCls} placeholder="0" />
              </label>
              <label className={labelCls}>
                Maximum
                <input type="number" value={block.slider_max ?? ""} onChange={(e) => update(block.id, { slider_max: e.target.value === "" ? undefined : Number(e.target.value) })} className={inputCls} placeholder="100" />
              </label>
              <label className={labelCls}>
                Step
                <input type="number" value={block.slider_step ?? ""} onChange={(e) => update(block.id, { slider_step: e.target.value === "" ? undefined : Number(e.target.value) })} className={inputCls} placeholder="1" />
              </label>
              <label className={labelCls}>
                Start value
                <input type="number" value={block.slider_start ?? ""} onChange={(e) => update(block.id, { slider_start: e.target.value === "" ? undefined : Number(e.target.value) })} className={inputCls} placeholder="Minimum" />
              </label>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={block.slider_show_value !== false} onChange={(e) => update(block.id, { slider_show_value: e.target.checked })} className="h-4 w-4" />
                Show the current value next to the slider
              </label>
            </div>
          )}
          {block.type === "image_choice" && (
            <div>
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">Options</p>
                <button
                  type="button"
                  onClick={() => update(block.id, { image_options: [...(block.image_options ?? []), { label: "", image_url: "" }] })}
                  className="text-sm font-medium text-emerald-700 underline"
                >
                  Add option
                </button>
              </div>
              <div className="mt-2 space-y-2">
                {(block.image_options ?? []).map((opt, optIdx) => (
                  <div key={optIdx} className="flex items-center gap-2">
                    {opt.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={opt.image_url} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
                    ) : (
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-neutral-100 text-lg">🖼️</span>
                    )}
                    <input
                      value={opt.label}
                      onChange={(e) => update(block.id, { image_options: (block.image_options ?? []).map((o, j) => (j === optIdx ? { ...o, label: e.target.value } : o)) })}
                      className={inputCls}
                      placeholder="Label (recorded on the order)"
                    />
                    <input
                      value={opt.image_url}
                      onChange={(e) => update(block.id, { image_options: (block.image_options ?? []).map((o, j) => (j === optIdx ? { ...o, image_url: e.target.value } : o)) })}
                      className={inputCls}
                      placeholder="Image URL"
                    />
                    {userId && (
                      <label className="shrink-0 cursor-pointer rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-100">
                        Upload
                        <input
                          type="file" accept="image/*" className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void uploadBlockImage(f, (url) => update(block.id, { image_options: (block.image_options ?? []).map((o, j) => (j === optIdx ? { ...o, image_url: url } : o)) }));
                            e.target.value = "";
                          }}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => update(block.id, { image_options: (block.image_options ?? []).filter((_, j) => j !== optIdx) })}
                      className="shrink-0 px-1 text-sm font-medium text-red-600"
                    >
                      Remove
                    </button>
                  </div>
                ))}
                {(block.image_options ?? []).length === 0 && (
                  <p className="text-xs text-neutral-500">No options yet. Add one per choice; the label is what the order records.</p>
                )}
              </div>
              <label className="mt-2 flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={Boolean(block.allow_multiple)} onChange={(e) => update(block.id, { allow_multiple: e.target.checked })} className="h-4 w-4" />
                Allow multiple picks (off = buyers pick exactly one)
              </label>
            </div>
          )}
          {block.type === "hidden" && (
            <div className="grid gap-3">
              <label className={labelCls}>
                Value (recorded on every order)
                <input value={block.hidden_value ?? ""} onChange={(e) => update(block.id, { hidden_value: e.target.value })} className={inputCls} placeholder="e.g. holiday-drive" />
              </label>
              <label className={labelCls}>
                URL parameter (optional)
                <input value={block.url_param ?? ""} onChange={(e) => update(block.id, { url_param: e.target.value })} className={inputCls} placeholder="e.g. source" />
                <span className="mt-1 block text-xs font-normal text-neutral-500">
                  When the buyer&apos;s link carries this parameter (…?source=instagram), its value is recorded instead of the fixed value above. Buyers never see this field. The value is data for your records, not a secret.
                </span>
              </label>
            </div>
          )}
          {block.type === "calculation" && (
            <div className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={labelCls}>
                  Operation
                  <select
                    value={block.calculation?.operation ?? "sum"}
                    onChange={(e) => update(block.id, { calculation: { operation: e.target.value as NonNullable<Block["calculation"]>["operation"], source_ids: block.calculation?.source_ids ?? [], display: block.calculation?.display ?? "number" } })}
                    className={inputCls}
                  >
                    <option value="sum">Sum of the sources</option>
                    <option value="average">Average of the sources</option>
                    <option value="product">Product of the sources</option>
                    <option value="difference">Difference (first minus second)</option>
                  </select>
                </label>
                <label className={labelCls}>
                  Display as
                  <select
                    value={block.calculation?.display ?? "number"}
                    onChange={(e) => update(block.id, { calculation: { operation: block.calculation?.operation ?? "sum", source_ids: block.calculation?.source_ids ?? [], display: e.target.value as NonNullable<Block["calculation"]>["display"] } })}
                    className={inputCls}
                  >
                    <option value="number">Number</option>
                    <option value="currency">Currency</option>
                    <option value="percent">Percent</option>
                  </select>
                </label>
              </div>
              <div>
                <p className="text-sm font-medium">Sources</p>
                <div className="mt-1.5 space-y-1">
                  {blocks.filter((b) => b.id !== block.id && isCalculationSource(b)).map((source) => {
                    const picked = (block.calculation?.source_ids ?? []).includes(source.id);
                    return (
                      <label key={source.id} className="flex items-center gap-2 text-sm font-normal">
                        <input
                          type="checkbox"
                          checked={picked}
                          onChange={(e) => {
                            const current = block.calculation?.source_ids ?? [];
                            update(block.id, {
                              calculation: {
                                operation: block.calculation?.operation ?? "sum",
                                display: block.calculation?.display ?? "number",
                                source_ids: e.target.checked ? [...current, source.id] : current.filter((id) => id !== source.id),
                              },
                            });
                          }}
                          className="h-4 w-4"
                        />
                        {source.label?.trim() || BLOCK_LABELS[source.type]}
                      </label>
                    );
                  })}
                  {blocks.filter((b) => b.id !== block.id && isCalculationSource(b)).length === 0 && (
                    <p className="text-xs text-neutral-500">No numeric fields yet. Add a Number, Slider, Price, or Rating field first.</p>
                  )}
                </div>
              </div>
              <p className="rounded-lg bg-neutral-50 px-3 py-2 text-sm text-neutral-600">
                {calculationFormulaText(block, blocks, (b) => b.label?.trim() || BLOCK_LABELS[b.type])}
                <span className="mt-0.5 block text-xs text-neutral-500">
                  Shown to buyers live and recorded on the order. It never changes the order total.
                </span>
              </p>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {block.type !== "rating" && block.type !== "file_upload" && block.type !== "slider" && block.type !== "multi_select" && block.type !== "image_choice" && block.type !== "hidden" && block.type !== "calculation" && block.type !== "poll" && (
              <label className={labelCls}>
                Placeholder
                <input value={block.placeholder ?? ""} onChange={(e) => update(block.id, { placeholder: e.target.value })} className={inputCls} />
              </label>
            )}
            <label className={labelCls}>
              Help text
              <input value={block.help_text ?? ""} onChange={(e) => update(block.id, { help_text: e.target.value })} className={inputCls} />
            </label>
          </div>
        </div>
      )}

      {block.type === "products" && (
        <p className="mt-2 text-sm text-neutral-500">Your product list (edited in the Products section below).</p>
      )}
      {block.type === "moq_progress" && (
        <p className="mt-2 text-sm text-neutral-500">Shows buyers a progress bar toward the minimum order quantity set in Settings.</p>
      )}
      {block.type === "customer_info" && (
        <div className="mt-3 grid gap-3">
          <p className="text-sm text-neutral-500">
            First name, last name, contact, and a username field, all required, plus an optional notes field.
          </p>
          <label className={labelCls}>
            Username field label
            <input
              value={block.username_label ?? ""}
              onChange={(e) => update(block.id, { username_label: e.target.value })}
              className={inputCls}
              placeholder="Username (Telegram / Discord / WhatsApp)"
            />
            <span className="mt-1 block text-xs font-normal text-neutral-500">
              The field always shows a fixed @ prefix. Blank uses the default label above.
            </span>
          </label>
        </div>
      )}
      {block.type === "address" && (
        <p className="mt-2 text-sm text-neutral-500">Standard shipping address fields. All fields required.</p>
      )}
      {block.type === "coupon" && (
        <p className="mt-2 text-sm text-neutral-500">Lets buyers enter a discount code (codes are managed in the Coupons section).</p>
      )}

      {STYLEABLE_BLOCK_TYPES.includes(block.type) && (
        <StyleEditor block={block} update={update} />
      )}

      <ConditionsEditor block={block} blocks={blocks} update={update} />
</>
  );
}
export function BlocksEditor({
  blocks,
  setBlocks,
  userId,
  onError,
  savedPayments,
  onSavePaymentToAccount,
}: {
  blocks: Block[];
  setBlocks: (b: Block[]) => void;
  userId?: string;
  onError?: (msg: string) => void;
  savedPayments?: PaymentMethod[];
  onSavePaymentToAccount?: (m: PaymentMethod) => void;
}) {
  // De-cluttered builder (drag-and-drop pass): the canvas shows one
  // collapsed row per block; the selected block's editor opens in the
  // inspector panel (right on desktop, below on mobile). Only one
  // block's editor is ever open. Blocks are added by dragging from the
  // palette onto the canvas (a drop indicator shows where the block
  // will land) or by clicking a palette chip, and reordered by dragging
  // a row (the up/down buttons remain as a fallback).
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dropAt, setDropAtState] = useState<number | null>(null);
  const dragIdx = useRef<number | null>(null);
  const paletteType = useRef<BlockType | null>(null);
  // Pointer (touch/pen) drag: native HTML5 drag events never fire for
  // touch, so palette chips and row handles also run a Pointer Events
  // drag. Mouse pointers are ignored here and keep the HTML5 path
  // below untouched. Both paths set paletteType/dragIdx and finish
  // through finishDrop(), so insert/reorder logic exists exactly once.
  // Activation: chips and handles carry touch-action: none (the rest
  // of the page scrolls normally), and a press only becomes a drag
  // after moving past the threshold in lib/pointer-drag.ts, so plain
  // taps still click (add / select) as before.
  const dropAtRef = useRef<number | null>(null);
  function setDropAt(at: number | null) {
    dropAtRef.current = at;
    setDropAtState(at);
  }
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const rowEls = useRef<(HTMLDivElement | null)[]>([]);
  const pointerDrag = useRef<{
    pointerId: number;
    kind: "palette" | "row";
    type: BlockType | null;
    idx: number | null;
    label: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    active: boolean;
  } | null>(null);
  const [dragGhost, setDragGhost] = useState<{ label: string; x: number; y: number } | null>(
    null,
  );
  const [dragSourceIdx, setDragSourceIdx] = useState<number | null>(null);
  // A completed/cancelled pointer drag is followed by a compatibility
  // click on the chip/handle; swallow that one click so a drag never
  // also click-adds or re-selects. Timestamped so a click that never
  // arrives cannot eat a later genuine tap.
  const suppressClickUntil = useRef(0);
  function consumeSuppressedClick(): boolean {
    if (Date.now() < suppressClickUntil.current) {
      suppressClickUntil.current = 0;
      return true;
    }
    return false;
  }
  const autoScrollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  function stopAutoScroll() {
    if (autoScrollTimer.current != null) {
      clearInterval(autoScrollTimer.current);
      autoScrollTimer.current = null;
    }
  }
  useEffect(() => stopAutoScroll, []);

  function update(id: string, patch: Partial<Block>) {
    setBlocks(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  }
  // Image uploads for the tranche-2 image surfaces (Image block, Image
  // Choice options): the same product-images bucket path as product
  // photos and payment QR codes.
  async function uploadBlockImage(file: File, apply: (url: string) => void) {
    if (!userId) return;
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const path = `${userId}/block-${uid()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { error } = await supabase.storage.from("product-images").upload(path, file);
    if (error) {
      onError?.(`Image upload failed: ${error.message}`);
      return;
    }
    const { data } = supabase.storage.from("product-images").getPublicUrl(path);
    apply(data.publicUrl);
  }
  function newBlockForType(type: BlockType): Block {
    const base: Block = { id: uid(), type };
    if ((FIELD_BLOCK_TYPES as string[]).includes(type)) {
      base.label = "";
      base.required = false;
      base.options = [];
    }
    if (type === "form_header") {
      base.heading = "";
      base.subheading = "";
    }
    if (type === "payment_instructions") {
      base.text = "";
      base.methods = [];
    }
    if (type === "payment_proof") {
      base.required = false;
      base.instructions = "";
    }
    if (type === "confirmation") {
      base.label = "";
      base.text = "";
      base.required = true; // consent blocks always block submit until checked
    }
    if (type === "text_panel") {
      base.heading = "";
      base.text = "";
    }
    if (type === "countdown") {
      base.heading = "";
      base.text = "";
      base.target_date = "";
      base.target_time = "";
      base.target_tz = "CT";
    }
    // Tranche-2 types: sensible starting configs the seller edits in
    // place (save validation flags the ones left incomplete).
    if (type === "slider") {
      base.slider_min = 0;
      base.slider_max = 100;
      base.slider_step = 1;
      base.slider_start = 0;
      base.slider_show_value = true;
    }
    if (type === "image_choice") {
      base.image_options = [];
      base.allow_multiple = false;
    }
    if (type === "hidden") {
      base.hidden_value = "";
      base.url_param = "";
    }
    if (type === "calculation") {
      base.calculation = { operation: "sum", source_ids: [], display: "number" };
    }
    if (type === "heading") {
      base.heading = "";
      base.text = "";
    }
    if (type === "hyperlink") {
      base.link_text = "";
      base.link_url = "";
      base.link_style = "link";
    }
    if (type === "image") {
      base.image_url = "";
      base.alt_text = "";
    }
    if (type === "section") {
      base.heading = "";
      base.text = "";
    }
    if (type === "agreement") {
      base.label = "";
      base.heading = "";
      base.agreement_items = [{ id: uid(), text: "" }];
      base.required = true; // every item is a required consent
    }
    return base;
  }
  function move(from: number, to: number) {
    if (to < 0 || to >= blocks.length) return;
    const copy = [...blocks];
    const [item] = copy.splice(from, 1);
    copy.splice(to, 0, item);
    setBlocks(copy);
  }
  function insertBlock(type: BlockType, at: number) {
    if (
      (SINGLETON_BLOCKS as string[]).includes(type) &&
      blocks.some((b) => b.type === type)
    )
      return;
    const base = newBlockForType(type);
    const copy = [...blocks];
    copy.splice(Math.max(0, Math.min(at, copy.length)), 0, base);
    setBlocks(copy);
    setSelectedId(base.id);
  }
  function addBlock(type: BlockType) {
    // Click-to-add fallback: after the selected block, else at the end.
    const sel = selectedId ? blocks.findIndex((b) => b.id === selectedId) : -1;
    insertBlock(type, sel >= 0 ? sel + 1 : blocks.length);
  }
  function duplicateBlock(idx: number) {
    const src = blocks[idx];
    const copyBlock: Block = { ...src, id: uid() };
    if (copyBlock.agreement_items)
      copyBlock.agreement_items = copyBlock.agreement_items.map((it) => ({ ...it, id: uid() }));
    const next = [...blocks];
    next.splice(idx + 1, 0, copyBlock);
    setBlocks(next);
    setSelectedId(copyBlock.id);
  }
  function removeBlock(id: string) {
    setBlocks(blocks.filter((b) => b.id !== id));
    if (selectedId === id) setSelectedId(null);
  }
  function onRowDragOver(e: React.DragEvent, idx: number) {
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setDropAt(e.clientY > rect.top + rect.height / 2 ? idx + 1 : idx);
  }
  function finishDrop(at: number | null = dropAtRef.current) {
    if (at != null) {
      if (paletteType.current) {
        insertBlock(paletteType.current, at);
      } else if (dragIdx.current != null) {
        const from = dragIdx.current;
        const target = at > from ? at - 1 : at;
        if (target !== from) move(from, target);
      }
    }
    paletteType.current = null;
    dragIdx.current = null;
    setDropAt(null);
  }
  // --- pointer (touch/pen) drag handlers, shared by chips and handles
  function updatePointerDrop(clientX: number, clientY: number) {
    const drag = pointerDrag.current;
    if (!drag?.active) return;
    const rows = rowEls.current
      .slice(0, blocks.length)
      .filter((el): el is HTMLDivElement => el != null)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, height: r.height };
      });
    const canvasEl = canvasRef.current;
    const cr = canvasEl?.getBoundingClientRect();
    setDropAt(
      pointerDropIndex({
        kind: drag.kind,
        clientX,
        clientY,
        canvas: cr ? { left: cr.left, right: cr.right, top: cr.top, bottom: cr.bottom } : null,
        rows,
      }),
    );
    setDragGhost({ label: drag.label, x: clientX, y: clientY });
  }
  function startAutoScroll() {
    stopAutoScroll();
    // While dragging, holding the finger near a viewport edge scrolls
    // the page so long canvases stay reachable; the drop indicator is
    // recomputed against the moved rows each tick.
    autoScrollTimer.current = setInterval(() => {
      const drag = pointerDrag.current;
      if (!drag?.active) return;
      const edge = 72;
      let dy = 0;
      if (drag.lastY < edge) dy = -14;
      else if (drag.lastY > window.innerHeight - edge) dy = 14;
      if (dy !== 0) {
        window.scrollBy(0, dy);
        updatePointerDrop(drag.lastX, drag.lastY);
      }
    }, 50);
  }
  function onPointerDragStart(
    e: React.PointerEvent,
    kind: "palette" | "row",
    opts: { type?: BlockType; idx?: number; label: string },
  ) {
    if (e.pointerType === "mouse" || !e.isPrimary || e.button !== 0) return;
    pointerDrag.current = {
      pointerId: e.pointerId,
      kind,
      type: opts.type ?? null,
      idx: opts.idx ?? null,
      label: opts.label,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      active: false,
    };
    // Capture so moves outside the chip/handle keep tracking; a plain
    // tap still produces its normal click on the same element.
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  function onPointerDragMove(e: React.PointerEvent) {
    const drag = pointerDrag.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    if (!drag.active) {
      if (!exceedsDragThreshold(drag.startX, drag.startY, e.clientX, e.clientY)) return;
      drag.active = true;
      if (drag.kind === "palette") paletteType.current = drag.type;
      else {
        dragIdx.current = drag.idx;
        setDragSourceIdx(drag.idx);
      }
      startAutoScroll();
    }
    updatePointerDrop(e.clientX, e.clientY);
  }
  function endPointerDrag(e: React.PointerEvent, commit: boolean) {
    const drag = pointerDrag.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    pointerDrag.current = null;
    stopAutoScroll();
    setDragGhost(null);
    setDragSourceIdx(null);
    if (!drag.active) return; // plain tap: let the click through
    suppressClickUntil.current = Date.now() + 500;
    if (commit) finishDrop(dropAtRef.current);
    else finishDrop(null);
  }
  function blockSummary(block: Block): string {
    const text = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
    switch (block.type) {
      case "form_header":
        return text(block.heading) || "Uses the form title";
      case "products":
        return "Your product list (edited in Products below)";
      case "moq_progress":
        return "Load bar toward the MOQ set in Settings";
      case "customer_info":
        return "Name, contact, and username fields";
      case "address":
        return "Shipping address fields";
      case "payment_instructions": {
        const n = block.methods?.length ?? 0;
        return n > 0
          ? `${n} payment method${n === 1 ? "" : "s"}`
          : text(block.text) || "No payment methods yet";
      }
      case "payment_proof":
        return text(block.instructions) || "Buyer uploads payment proof";
      case "coupon":
        return "Buyers can enter a discount code";
      case "confirmation":
        return text(block.label) || text(block.text) || "Consent checkbox";
      case "text_panel":
        return text(block.heading) || text(block.text) || "Read-only panel";
      case "countdown":
        return (
          text(block.heading) ||
          (block.target_date ? `Counts down to ${block.target_date}` : "No target set yet")
        );
      case "heading":
        return text(block.heading) || "Heading";
      case "hyperlink":
        return text(block.link_text) || text(block.link_url) || "Link";
      case "divider":
        return "Horizontal line";
      case "image":
        return text(block.alt_text) || text(block.image_url) || "Image";
      case "section":
        return text(block.heading) || "Section header";
      case "agreement":
        return text(block.label) || text(block.heading) || "Agreement items";
      case "page_break":
        return "Everything below starts a new page";
      case "hidden":
        return text(block.hidden_value) || "Hidden value";
      case "calculation":
        return text(block.label) || "Calculated from other fields";
      default:
        return text(block.label) || "Untitled question";
    }
  }

  const presentSingletons = new Set(
    blocks.filter((b) => (SINGLETON_BLOCKS as string[]).includes(b.type)).map((b) => b.type),
  );
  const selected = blocks.find((b) => b.id === selectedId) ?? null;

  const paletteGroups: { label: string; types: readonly BlockType[] }[] = [
    { label: "Form sections", types: SINGLETON_BLOCKS },
    { label: "Questions", types: FIELD_BLOCK_TYPES },
    { label: "Content blocks", types: CONTENT_BLOCK_TYPES },
  ];

  /** The full per-block editor (fields, style panel, conditions) for the inspector. */
  /** The full per-block editor (fields, style panel, conditions) for the inspector. */
  function blockEditor(block: Block) {
    return (
      <BlockEditorFields
        block={block}
        blocks={blocks}
        update={update}
        userId={userId}
        onError={onError}
        savedPayments={savedPayments}
        onSavePaymentToAccount={onSavePaymentToAccount}
        uploadImage={uploadBlockImage}
      />
    );
  }

  return (
    <section className={sectionCls}>
      <h2 className="font-semibold">Form blocks</h2>
      <p className="mt-1 text-sm text-neutral-500">
        Drag a block from the palette onto the form, drag a row by its handle to reorder, and
        click a block to edit it. Only the selected block&apos;s settings are open, in the panel
        on the right (below the form on phones).
      </p>

      <div className="mt-4 space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 p-3">
        {paletteGroups.map((group) => (
          <div key={group.label} className="flex flex-wrap items-center gap-1.5">
            <span className="w-28 shrink-0 text-xs font-semibold uppercase tracking-wide text-neutral-400">
              {group.label}
            </span>
            {group.types.map((t) => {
              const taken = presentSingletons.has(t);
              return (
                <button
                  key={t}
                  type="button"
                  disabled={taken}
                  draggable={!taken}
                  onDragStart={(e) => {
                    paletteType.current = t;
                    e.dataTransfer.effectAllowed = "copy";
                    e.dataTransfer.setData("text/plain", t);
                  }}
                  onDragEnd={() => {
                    paletteType.current = null;
                    setDropAt(null);
                  }}
                  onPointerDown={(e) =>
                    onPointerDragStart(e, "palette", { type: t, label: BLOCK_LABELS[t] })
                  }
                  onPointerMove={onPointerDragMove}
                  onPointerUp={(e) => endPointerDrag(e, true)}
                  onPointerCancel={(e) => endPointerDrag(e, false)}
                  onContextMenu={(e) => {
                    if (pointerDrag.current) e.preventDefault();
                  }}
                  onClick={() => {
                    if (consumeSuppressedClick()) return;
                    addBlock(t);
                  }}
                  title={taken ? "Already on the form" : "Drag onto the form, or click to add"}
                  className="cursor-grab touch-none select-none [-webkit-touch-callout:none] rounded-full border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium hover:border-emerald-500 hover:text-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {BLOCK_LABELS[t]}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div
          ref={canvasRef}
          className="min-w-0 space-y-1.5"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            finishDrop();
          }}
        >
          {blocks.map((block, idx) => (
            <div key={block.id}>
              {dropAt === idx && <div className="mb-1.5 h-1 rounded bg-emerald-500" />}
              <div
                ref={(el) => {
                  rowEls.current[idx] = el;
                }}
                draggable
                onDragStart={(e) => {
                  dragIdx.current = idx;
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", block.id);
                }}
                onDragEnd={() => {
                  dragIdx.current = null;
                  setDropAt(null);
                }}
                onDragOver={(e) => onRowDragOver(e, idx)}
                onClick={() => {
                  if (consumeSuppressedClick()) return;
                  setSelectedId(block.id);
                }}
                className={`flex cursor-pointer flex-wrap items-center gap-2 rounded-lg border px-3 py-2.5 ${
                  selectedId === block.id
                    ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                    : "border-neutral-200 bg-neutral-50 hover:border-neutral-300"
                } ${dragSourceIdx === idx ? "opacity-40" : ""}`}
              >
                <button
                  type="button"
                  aria-label={`Drag to reorder ${BLOCK_LABELS[block.type]}`}
                  onPointerDown={(e) =>
                    onPointerDragStart(e, "row", { idx, label: BLOCK_LABELS[block.type] })
                  }
                  onPointerMove={onPointerDragMove}
                  onPointerUp={(e) => endPointerDrag(e, true)}
                  onPointerCancel={(e) => endPointerDrag(e, false)}
                  onContextMenu={(e) => {
                    if (pointerDrag.current) e.preventDefault();
                  }}
                  className="-my-2 cursor-grab touch-none select-none [-webkit-touch-callout:none] px-1 py-2 text-base leading-none text-neutral-400"
                  title="Drag to reorder"
                >
                  ⠿
                </button>
                <span className="shrink-0 rounded bg-neutral-900 px-2 py-0.5 text-xs font-semibold text-white">
                  {BLOCK_LABELS[block.type]}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm text-neutral-600">
                  {blockSummary(block)}
                </span>
                {block.required && (
                  <span className="shrink-0 text-xs font-medium text-red-500">Required</span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    move(idx, idx - 1);
                  }}
                  className="px-1 text-sm"
                  title="Move up"
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    move(idx, idx + 1);
                  }}
                  className="px-1 text-sm"
                  title="Move down"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    duplicateBlock(idx);
                  }}
                  className="px-1 text-sm font-medium text-neutral-600"
                  title="Duplicate block"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeBlock(block.id);
                  }}
                  className="px-1 text-sm font-medium text-red-600"
                  title="Remove block"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
          {dropAt === blocks.length && blocks.length > 0 && (
            <div className="h-1 rounded bg-emerald-500" />
          )}
          <div
            className="rounded-lg border border-dashed border-neutral-300 px-3 py-3 text-center text-xs text-neutral-400"
            onDragOver={(e) => {
              e.preventDefault();
              setDropAt(blocks.length);
            }}
          >
            {blocks.length === 0
              ? "Drop a block here, or click one in the palette above"
              : "Drop here to add at the end"}
          </div>
        </div>

        <div className="min-w-0 lg:sticky lg:top-28">
          {selected ? (
            <div className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-2">
                <span className="rounded bg-neutral-900 px-2 py-0.5 text-xs font-semibold text-white">
                  {BLOCK_LABELS[selected.type]}
                </span>
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="px-1 text-sm font-medium text-neutral-500 hover:text-neutral-800"
                >
                  Close
                </button>
              </div>
              {blockEditor(selected)}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-neutral-300 p-4 text-sm text-neutral-500">
              Select a block to edit its settings. Drag rows to reorder them; drag from the
              palette (or click a palette block) to add one.
            </div>
          )}
        </div>
      </div>
      {dragGhost && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-[130%] rounded-full border border-emerald-600 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 shadow-lg"
          style={{ left: dragGhost.x, top: dragGhost.y }}
        >
          {dragGhost.label}
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------- payment methods
/**
 * Structured payment methods editor (P0-7 completeness): method type,
 * logo, buyer note, QR (upload or image URL), transaction limit +
 * payment adjustment, and the Published toggle, on top of the original
 * label/network/address/instructions/verification/confirmation fields.
 * Also used for account-level Saved Payments in Settings (title/intro
 * props), where the same editor manages profiles.saved_payment_methods.
 */
export function PaymentMethodsEditor({
  methods,
  onChange,
  userId,
  onError,
  title = "Structured payment methods",
  intro,
  savedMethods,
  onImportSaved,
  onSaveToAccount,
}: {
  methods: PaymentMethod[];
  onChange: (m: PaymentMethod[]) => void;
  userId?: string;
  onError?: (msg: string) => void;
  title?: string;
  intro?: string;
  savedMethods?: PaymentMethod[];
  onImportSaved?: (m: PaymentMethod) => void;
  onSaveToAccount?: (m: PaymentMethod) => void;
}) {
  const [savedPick, setSavedPick] = useState("");
  // Launch-test fix #11: when a type change flips how buyers confirm
  // the method (hash <-> screenshot), the seller gets a one-line note
  // under that method instead of the mode changing silently.
  const [confirmNotes, setConfirmNotes] = useState<Record<string, string>>({});
  function update(idx: number, patch: Partial<PaymentMethod>) {
    onChange(methods.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
  }
  function changeType(idx: number, type: PaymentMethodType) {
    const m = methods[idx];
    const prevTypeLabel = PAYMENT_METHOD_TYPES.find((t) => t.value === m.type)?.label;
    const patch: Partial<PaymentMethod> = { type };
    // Keep the label in sync until the seller names the method themselves.
    if (type !== "custom" && (!m.label.trim() || m.label === prevTypeLabel)) {
      patch.label = PAYMENT_METHOD_TYPES.find((t) => t.value === type)?.label ?? m.label;
    }
    const before = methodConfirmation(m);
    const after = methodConfirmation({ ...m, ...patch });
    if (before !== after) {
      setConfirmNotes((prev) => ({
        ...prev,
        [m.id]:
          after === "hash"
            ? "Heads up: with this type, buyers confirm payment with a transaction hash / TXID (required) instead of a screenshot upload."
            : "Heads up: with this type, buyers confirm payment with a screenshot upload (required) instead of a transaction hash / TXID.",
      }));
    }
    update(idx, patch);
  }
  async function uploadQr(idx: number, file: File) {
    const supabase = getBrowserSupabase();
    if (!supabase || !userId) return;
    const path = `${userId}/qr-${uid()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { error } = await supabase.storage.from("product-images").upload(path, file);
    if (error) {
      onError?.(`QR upload failed: ${error.message}`);
      return;
    }
    const { data } = supabase.storage.from("product-images").getPublicUrl(path);
    update(idx, { qr_url: data.publicUrl });
  }
  const importable = (savedMethods ?? []).filter(
    (s) => !isSavedPaymentDuplicate(methods, s),
  );
  return (
    <div>
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">{title}</p>
        <button
          type="button"
          onClick={() =>
            onChange([
              ...methods,
              {
                id: uid(), label: "", type: "custom", network: "", address: "",
                instructions: "", verification_label: "", verification_help: "",
                logo: "auto", published: true,
              },
            ])
          }
          className="text-sm font-medium text-emerald-700 underline"
        >
          Add method
        </button>
      </div>
      <p className="mt-1 text-xs text-neutral-500">
        {intro ??
          "Buyers pick one by radio; the form then shows its logo, address in a copyable box, your note and instructions, its QR code, and the live amount to pay (including any surcharge or discount below). The confirmation follows the method: crypto confirms by transaction hash, Cash App / Venmo style methods by screenshot upload. Unpublished methods are not offered. Leave empty to use only the free-text instructions above."}
      </p>
      {onImportSaved && importable.length > 0 && (
        <div className="mt-2 flex items-center gap-2">
          <select
            value={savedPick}
            onChange={(e) => setSavedPick(e.target.value)}
            className={`${inputCls} w-auto flex-1`}
          >
            <option value="">Add from saved payments...</option>
            {importable.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label || "Untitled method"}{s.address ? ` (${s.address})` : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!savedPick}
            onClick={() => {
              const s = importable.find((x) => x.id === savedPick);
              if (s) onImportSaved(s);
              setSavedPick("");
            }}
            className="shrink-0 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
          >
            Add
          </button>
        </div>
      )}
      <div className="mt-2 space-y-3">
        {methods.map((m, idx) => {
          const adjKind = m.adjustment_kind ?? "none";
          const adjIsPercent = adjKind === "surcharge_percent" || adjKind === "discount_percent";
          return (
          <div key={m.id} className="rounded-lg border border-neutral-200 bg-white p-3">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={m.published !== false}
                  onChange={(e) => update(idx, { published: e.target.checked })}
                  className="h-4 w-4"
                />
                Published
                <span className="text-xs font-normal text-neutral-500">
                  (unpublished methods are not offered at checkout)
                </span>
              </label>
              <button type="button" onClick={() => onChange(methods.filter((_, i) => i !== idx))} className="text-sm font-medium text-red-600">
                Remove method
              </button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className={labelCls}>
                Method type
                <select
                  value={m.type ?? "custom"}
                  onChange={(e) => changeType(idx, e.target.value as PaymentMethodType)}
                  className={inputCls}
                >
                  {PAYMENT_METHOD_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </label>
              <label className={labelCls}>
                Label
                <input value={m.label} onChange={(e) => update(idx, { label: e.target.value })} className={inputCls} placeholder="Cash App" />
              </label>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {/* Launch-test fix #16: the Network field only means
                  anything for crypto methods; other types do not show
                  it (its "Ethereum" placeholder misled sellers into
                  filling it in for Cash App / Venmo / Zelle). A legacy
                  non-crypto method that already carries a network
                  keeps the field so the value stays editable. */}
              {(m.type === "crypto" || Boolean(m.network?.trim())) && (
                <label className={labelCls}>
                  Network (optional)
                  <input value={m.network ?? ""} onChange={(e) => update(idx, { network: e.target.value })} className={inputCls} placeholder="Ethereum" />
                </label>
              )}
              <label className={labelCls}>
                Logo
                <select
                  value={m.logo ?? "auto"}
                  onChange={(e) => update(idx, { logo: e.target.value as PaymentLogoChoice })}
                  className={inputCls}
                >
                  {PAYMENT_LOGO_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className={`${labelCls} mt-3`}>
              Payment address / handle
              <input value={m.address} onChange={(e) => update(idx, { address: e.target.value })} className={inputCls} placeholder="$YourCashtag or 0x..." />
            </label>
            <label className={`${labelCls} mt-3`}>
              Optional note (shown to buyers with the method)
              <input value={m.note ?? ""} onChange={(e) => update(idx, { note: e.target.value })} className={inputCls} placeholder="e.g. Use Friends & Family" />
            </label>
            <div className="mt-3">
              <span className={labelCls}>QR code (optional)</span>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <input
                  value={m.qr_url ?? ""}
                  onChange={(e) => update(idx, { qr_url: e.target.value })}
                  className={`${inputCls} min-w-52 flex-1`}
                  placeholder="Use image from URL: https://..."
                />
                {userId && (
                  <label className="shrink-0 cursor-pointer rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-100">
                    Upload QR
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void uploadQr(idx, f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
                {m.qr_url?.trim() && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.qr_url} alt="" className="h-12 w-12 rounded border border-neutral-200 object-contain" />
                )}
              </div>
            </div>
            <label className={`${labelCls} mt-3`}>
              Instructions (optional)
              <textarea value={m.instructions ?? ""} onChange={(e) => update(idx, { instructions: e.target.value })} rows={2} className={inputCls} placeholder="Send as friends & family. Put your order number in the note." />
            </label>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className={labelCls}>
                Verification field label
                <input value={m.verification_label ?? ""} onChange={(e) => update(idx, { verification_label: e.target.value })} className={inputCls} placeholder="Transaction hash / TXID" />
              </label>
              <label className={labelCls}>
                Verification helper text
                <input value={m.verification_help ?? ""} onChange={(e) => update(idx, { verification_help: e.target.value })} className={inputCls} placeholder="Found in your wallet under the transaction details." />
              </label>
            </div>
            <label className={`${labelCls} mt-3`}>
              Confirmation
              <select
                value={methodConfirmation(m)}
                onChange={(e) => {
                  setConfirmNotes((prev) => {
                    const next = { ...prev };
                    delete next[m.id];
                    return next;
                  });
                  update(idx, { confirmation: e.target.value as PaymentMethod["confirmation"] });
                }}
                className={inputCls}
              >
                <option value="hash">Transaction hash / TXID</option>
                <option value="screenshot">Screenshot upload</option>
              </select>
              <span className="mt-1 block text-xs font-normal text-neutral-500">
                {methodConfirmation(m) === "hash"
                  ? "The verification field above is required; the payment proof upload becomes optional for this method."
                  : "A payment proof screenshot becomes required (the upload card names this method); the verification field above becomes optional."}
              </span>
              {confirmNotes[m.id] && (
                <span className="mt-1 block rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">
                  {confirmNotes[m.id]}
                </span>
              )}
            </label>
            <div className="mt-3 rounded-lg bg-neutral-50 p-3">
              <p className="text-sm font-medium">Limits &amp; payment adjustment</p>
              <div className="mt-2 grid gap-3 sm:grid-cols-3">
                <label className={labelCls}>
                  Transaction limit (USD)
                  <MoneyInput
                    cents={m.transaction_limit_cents ?? null}
                    onChange={(c) => update(idx, { transaction_limit_cents: c })}
                    placeholder="Unlimited"
                  />
                  <span className="mt-1 block text-xs font-normal text-neutral-500">
                    0 means unlimited.
                  </span>
                </label>
                <label className={labelCls}>
                  Payment adjustment
                  <select
                    value={adjKind}
                    onChange={(e) => update(idx, { adjustment_kind: e.target.value as PaymentAdjustmentKind })}
                    className={inputCls}
                  >
                    {PAYMENT_ADJUSTMENT_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </label>
                {adjKind !== "none" && (
                  <label className={labelCls}>
                    {adjIsPercent ? "Percent" : "Amount (USD)"}
                    {adjIsPercent ? (
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={m.adjustment_value ?? ""}
                        onChange={(e) =>
                          update(idx, { adjustment_value: e.target.value === "" ? 0 : Number(e.target.value) })
                        }
                        className={inputCls}
                      />
                    ) : (
                      <MoneyInput
                        cents={m.adjustment_value ?? null}
                        onChange={(c) => update(idx, { adjustment_value: c ?? 0 })}
                      />
                    )}
                    <span className="mt-1 block text-xs font-normal text-neutral-500">
                      Added to (surcharge) or taken off (discount) the order total,
                      and recorded on the order.
                    </span>
                  </label>
                )}
              </div>
            </div>
            {onSaveToAccount && (
              <div className="mt-2 text-right">
                <button
                  type="button"
                  onClick={() => onSaveToAccount(m)}
                  className="text-sm font-medium text-emerald-700 underline"
                >
                  Save to my saved payments
                </button>
              </div>
            )}
          </div>
          );
        })}
        {methods.length === 0 && (
          <p className="text-xs text-neutral-500">No structured methods yet.</p>
        )}
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- products
/**
 * One variant row (P1-10, audit §4): name, price, the infinity toggle,
 * STOCK, LOW ALERT, MAX/ORDER, the Published toggle, and the footer
 * chips (Sale / Bulk / Note) that open their inline panels. The SALE
 * panel's end date + time are America/Chicago wall clock ("Times in
 * America/Chicago"); the stored value is the converted instant.
 */
function VariantRowEditor({
  variant,
  onChange,
  onRemove,
}: {
  variant: ProductVariant;
  onChange: (patch: Partial<ProductVariant>) => void;
  onRemove: () => void;
}) {
  const [panel, setPanel] = useState<"sale" | "bulk" | "note" | "coa" | null>(null);
  const hasSale = variant.sale_price_cents != null;
  const bulkTiers = variant.bulk_tiers ?? [];
  const hasNote = Boolean(variant.note?.trim());
  const coas = variant.coas ?? [];
  const low = variantLowStock(variant);
  const [endsDate, setEndsDate] = useState(
    () => chicagoDateTime(variant.sale_ends_at)?.date ?? "",
  );
  const [endsTime, setEndsTime] = useState(
    () => chicagoDateTime(variant.sale_ends_at)?.time ?? "",
  );
  useEffect(() => {
    const c = chicagoDateTime(variant.sale_ends_at);
    setEndsDate(c?.date ?? "");
    setEndsTime(c?.time ?? "");
  }, [variant.sale_ends_at]);

  function changeEnds(date: string, time: string) {
    setEndsDate(date);
    setEndsTime(time);
    if (date && time) {
      const ms = chicagoInstantMs(date, time);
      if (ms != null) onChange({ sale_ends_at: new Date(ms).toISOString() });
    } else if (!date && !time) {
      onChange({ sale_ends_at: null });
    }
  }

  function updateTier(tIdx: number, patch: Partial<VariantBulkTier>) {
    onChange({
      bulk_tiers: bulkTiers.map((t, j) => (j === tIdx ? { ...t, ...patch } : t)),
    });
  }

  function updateCoa(cIdx: number, patch: Partial<VariantCoa>) {
    onChange({
      coas: coas.map((c, j) => (j === cIdx ? { ...c, ...patch } : c)),
    });
  }

  const chipCls = (active: boolean, open: boolean) =>
    `rounded-full px-3 py-1 text-xs font-semibold ${
      open
        ? "bg-neutral-900 text-white"
        : active
          ? "bg-emerald-100 text-emerald-800"
          : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
    }`;

  return (
    <div className="overflow-x-auto rounded-lg border border-neutral-200">
      <div className="min-w-[560px] p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_130px_auto] sm:items-end">
        <label className={labelCls}>
          Variant name
          <input
            value={variant.name}
            onChange={(e) => onChange({ name: e.target.value })}
            className={inputCls}
            placeholder="e.g. Small, Medium, Large"
          />
        </label>
        <label className={labelCls}>
          Price
          <MoneyInput
            cents={variant.price_cents}
            onChange={(c) => onChange({ price_cents: c ?? 0 })}
          />
        </label>
        <div className="flex items-center gap-3 pb-1">
          <label className="flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={variantPublished(variant)}
              onChange={(e) => onChange({ published: e.target.checked })}
              className="h-4 w-4"
            />
            Published
          </label>
          <button type="button" onClick={onRemove} className="text-sm font-medium text-red-600">
            Remove
          </button>
        </div>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-4">
        <label className={`${labelCls} flex items-center gap-2 pt-6`}>
          <input
            type="checkbox"
            checked={Boolean(variant.unlimited)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? { unlimited: true, stock_quantity: null }
                  : { unlimited: false },
              )
            }
            className="h-4 w-4"
          />
          <span>
            ∞ Unlimited
            <span className="block text-xs font-normal text-neutral-500">Stock not tracked</span>
          </span>
        </label>
        <label className={labelCls}>
          Stock
          <input
            type="number"
            min="0"
            disabled={Boolean(variant.unlimited)}
            value={variant.unlimited ? "" : (variant.stock_quantity ?? "")}
            onChange={(e) =>
              onChange({
                stock_quantity: e.target.value === "" ? null : Number(e.target.value),
              })
            }
            className={inputCls}
            placeholder={variant.unlimited ? "∞" : "Unlimited"}
          />
        </label>
        <label className={labelCls}>
          Low alert
          <input
            type="number"
            min="0"
            value={variant.low_stock_alert ?? ""}
            onChange={(e) =>
              onChange({
                low_stock_alert: e.target.value === "" ? null : Number(e.target.value),
              })
            }
            className={inputCls}
            placeholder="None"
          />
        </label>
        <label className={labelCls}>
          Max / order
          <input
            type="number"
            min="0"
            value={variant.max_per_order ?? ""}
            onChange={(e) =>
              onChange({
                max_per_order: e.target.value === "" ? null : Number(e.target.value),
              })
            }
            className={inputCls}
            placeholder="Maximum quantity..."
          />
        </label>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPanel(panel === "sale" ? null : "sale")}
          className={chipCls(hasSale, panel === "sale")}
        >
          💰 Sale{hasSale ? `: ${formatMoney(variant.sale_price_cents as number)}` : ""}
        </button>
        <button
          type="button"
          onClick={() => setPanel(panel === "bulk" ? null : "bulk")}
          className={chipCls(bulkTiers.length > 0, panel === "bulk")}
        >
          📦 Bulk{bulkTiers.length > 0 ? ` (${bulkTiers.length})` : ""}
        </button>
        <button
          type="button"
          onClick={() => setPanel(panel === "note" ? null : "note")}
          className={chipCls(hasNote, panel === "note")}
        >
          🗒 Note{hasNote ? " ✓" : ""}
        </button>
        <button
          type="button"
          onClick={() => setPanel(panel === "coa" ? null : "coa")}
          className={chipCls(coas.length > 0, panel === "coa")}
        >
          🔬 COA{coas.length > 0 ? ` (${coas.length})` : ""}
        </button>
        {low && (
          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
            ⚠ Low stock: {variant.stock_quantity} left (alert at {variant.low_stock_alert})
          </span>
        )}
      </div>

      {panel === "sale" && (
        <div className="mt-3 rounded-lg bg-amber-50 p-3">
          {hasSale ? (
            <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
              <label className={labelCls}>
                Sale price
                <MoneyInput
                  cents={variant.sale_price_cents ?? null}
                  onChange={(c) => onChange({ sale_price_cents: c })}
                />
              </label>
              <label className={labelCls}>
                Sale ends (date)
                <input
                  type="date"
                  value={endsDate}
                  onChange={(e) => changeEnds(e.target.value, endsTime)}
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                Sale ends (time)
                <input
                  type="time"
                  value={endsTime}
                  onChange={(e) => changeEnds(endsDate, e.target.value)}
                  className={inputCls}
                />
              </label>
              <p className="text-xs text-neutral-500">
                Times in America/Chicago. Leave the end blank to run the sale until you
                remove it. An expired sale falls back to the regular price.
              </p>
              <button
                type="button"
                onClick={() => onChange({ sale_price_cents: null, sale_ends_at: null })}
                className="justify-self-start text-sm font-medium text-red-600"
              >
                × Remove sale
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onChange({ sale_price_cents: variant.price_cents })}
              className="text-sm font-medium text-emerald-700 underline"
            >
              Add a sale price
            </button>
          )}
        </div>
      )}

      {panel === "bulk" && (
        <div className="mt-3 rounded-lg bg-emerald-50 p-3">
          {bulkTiers.length === 0 && (
            <p className="text-xs text-neutral-500">
              No bulk tiers yet. The usual start is Buy 5 = 10% off.
            </p>
          )}
          <div className="space-y-2">
            {bulkTiers.map((t, tIdx) => (
              <div key={tIdx} className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-neutral-600">Buy</span>
                <input
                  type="number"
                  min="1"
                  value={t.min_qty}
                  onChange={(e) => updateTier(tIdx, { min_qty: Number(e.target.value) })}
                  className={`${inputCls} max-w-20`}
                  aria-label="Buy quantity"
                />
                <span className="text-sm text-neutral-600">=</span>
                {t.kind === "percent" ? (
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={t.value}
                    onChange={(e) => updateTier(tIdx, { value: Number(e.target.value) })}
                    className={`${inputCls} max-w-20`}
                    aria-label="Discount percent"
                  />
                ) : (
                  <div className="max-w-28 flex-1">
                    <MoneyInput
                      cents={t.value}
                      onChange={(c) => updateTier(tIdx, { value: c ?? 0 })}
                    />
                  </div>
                )}
                <select
                  value={t.kind}
                  onChange={(e) =>
                    updateTier(tIdx, { kind: e.target.value as VariantBulkTier["kind"] })
                  }
                  className={`${inputCls} max-w-40`}
                  aria-label="Discount kind"
                >
                  {VARIANT_BULK_KIND_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    onChange({ bulk_tiers: bulkTiers.filter((_, j) => j !== tIdx) })
                  }
                  className="px-1 text-sm font-medium text-red-600"
                  aria-label="Remove tier"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-4">
            <button
              type="button"
              onClick={() =>
                onChange({
                  bulk_tiers: [
                    ...bulkTiers,
                    bulkTiers.length === 0
                      ? { ...DEFAULT_VARIANT_BULK_TIER }
                      : { ...bulkTiers[bulkTiers.length - 1] },
                  ],
                })
              }
              className="text-sm font-medium text-emerald-700 underline"
            >
              + Add Tier
            </button>
            {bulkTiers.length > 0 && (
              <button
                type="button"
                onClick={() => onChange({ bulk_tiers: [] })}
                className="text-sm font-medium text-red-600"
              >
                × Remove all
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-neutral-500">
            Applies to this variant only, on top of the product&apos;s bulk tiers: the
            product tier sets the unit price first, then this discount comes off it.
          </p>
        </div>
      )}

      {panel === "note" && (
        <div className="mt-3 rounded-lg bg-neutral-50 p-3">
          <label className={labelCls}>
            Note (shown to buyers with this variant)
            <input
              value={variant.note ?? ""}
              onChange={(e) => onChange({ note: e.target.value })}
              className={inputCls}
              placeholder="e.g. Ships in about 2 weeks"
            />
          </label>
        </div>
      )}

      {panel === "coa" && (
        <div className="mt-3 rounded-lg bg-neutral-50 p-3">
          <p className={labelCls}>Batches / COA links (shown to buyers with this variant)</p>
          {coas.map((c, i) => (
            <div key={i} className="mt-2">
              <div className="flex items-center gap-2">
                <input
                  value={c.batch ?? ""}
                  onChange={(e) => updateCoa(i, { batch: e.target.value })}
                  className={inputCls}
                  placeholder="Batch number"
                />
                <input
                  value={c.vendor ?? ""}
                  onChange={(e) => updateCoa(i, { vendor: e.target.value })}
                  className={inputCls}
                  placeholder="Vendor"
                />
                <button
                  type="button"
                  onClick={() => onChange({ coas: coas.filter((_, j) => j !== i) })}
                  aria-label="Remove this batch"
                  className="px-1 text-lg font-bold text-neutral-500 hover:text-neutral-800"
                >
                  ×
                </button>
              </div>
              <input
                value={c.url ?? ""}
                onChange={(e) => updateCoa(i, { url: e.target.value })}
                className={`${inputCls} mt-2`}
                placeholder="COA file link (https://...)"
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() => onChange({ coas: [...coas, {}] })}
            className="mt-2 text-xs font-semibold text-neutral-600 underline hover:text-neutral-900"
          >
            + Add a batch
          </button>
          <p className="mt-2 text-xs text-neutral-500">
            Add one row per batch in stock for this variant. Leave the link blank when
            no COA is available; the listing will say so next to the batch.
          </p>
        </div>
      )}
      </div>
    </div>
  );
}

/** Tags editor (P1-10, audit §4 Tags tab): the four defaults plus seller customs. */
function ProductTagsEditor({
  tags,
  onChange,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
}) {
  const [custom, setCustom] = useState("");
  function toggle(label: string) {
    onChange(
      tags.includes(label) ? tags.filter((t) => t !== label) : [...tags, label],
    );
  }
  function addCustom() {
    const label = custom.trim();
    if (!label) return;
    if (!tags.includes(label)) onChange([...tags, label]);
    setCustom("");
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {DEFAULT_PRODUCT_TAGS.map(({ label, emoji }) => (
          <button
            key={label}
            type="button"
            onClick={() => toggle(label)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              tags.includes(label)
                ? "bg-neutral-900 text-white"
                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
            }`}
          >
            {emoji} {label}
          </button>
        ))}
        {tags
          .filter((t) => !DEFAULT_PRODUCT_TAGS.some((d) => d.label === t))
          .map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1.5 rounded-full bg-neutral-900 px-3 py-1 text-xs font-semibold text-white"
            >
              {t}
              <button
                type="button"
                onClick={() => toggle(t)}
                aria-label={`Remove tag ${t}`}
                className="font-bold"
              >
                ×
              </button>
            </span>
          ))}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustom();
            }
          }}
          className={`${inputCls} max-w-56`}
          placeholder="Custom tag"
        />
        <button
          type="button"
          onClick={addCustom}
          className="shrink-0 text-sm font-medium text-emerald-700 underline"
        >
          + Add Tag
        </button>
      </div>
      <p className="mt-1 text-xs text-neutral-500">Product tags show above the products.</p>
    </div>
  );
}


/**
 * The product Display settings editor (P1-10), extracted from
 * ProductsEditor so the rebuilt builder's Products > Display tab
 * renders the same controls without mounting the product list.
 */
export function ProductDisplayEditor({
  display,
  setDisplay,
}: {
  display?: ProductDisplaySettings;
  setDisplay: (d: ProductDisplaySettings) => void;
}) {
  const resolvedDisplay: ResolvedProductDisplay = resolveProductDisplay({
    moq: 0,
    currency: "USD",
    seller_email_notify: true,
    product_display: display,
  });
  return (
      <div className="mt-4 rounded-lg border border-neutral-200 p-4">
        <p className="text-sm font-semibold">Display</p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <p className={labelCls}>Product Display Style</p>
            <div className="mt-1.5 flex gap-2">
              {(
                [
                  { value: "individual", label: "Individual" },
                  { value: "dropdown", label: "Dropdown buy multiple" },
                ] as const
              ).map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setDisplay({ ...display, display_style: o.value })}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                    resolvedDisplay.display_style === o.value
                      ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                      : "border-neutral-300 hover:bg-neutral-50"
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-neutral-500">
              Individual gives every variant its own quantity row. Dropdown keeps one
              option picker per product.
            </p>
          </div>
          <div>
            <p className={labelCls}>Quantity Input Style</p>
            <div className="mt-1.5 flex gap-2">
              {(
                [
                  { value: "number", label: "Number Input" },
                  { value: "dropdown", label: "Dropdown preset" },
                ] as const
              ).map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setDisplay({ ...display, quantity_style: o.value })}
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                    resolvedDisplay.quantity_style === o.value
                      ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                      : "border-neutral-300 hover:bg-neutral-50"
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <label className={labelCls}>
            Image Size
            <select
              value={display?.image_size ?? ""}
              onChange={(e) =>
                setDisplay({
                  ...display,
                  image_size:
                    e.target.value === ""
                      ? null
                      : (e.target.value as NonNullable<ProductDisplaySettings["image_size"]>),
                })
              }
              className={inputCls}
            >
              <option value="">Default</option>
              <option value="small">Small 120</option>
              <option value="medium">Medium 200</option>
              <option value="large">Large 320</option>
              <option value="square">Square 1:1</option>
              <option value="original">Original</option>
            </select>
          </label>
          <label className={labelCls}>
            Buyer Low Stock Display
            <input
              type="number"
              min="0"
              value={display?.low_stock_threshold ?? ""}
              onChange={(e) =>
                setDisplay({
                  ...display,
                  low_stock_threshold:
                    e.target.value === "" ? null : Number(e.target.value),
                })
              }
              className={inputCls}
              placeholder="Always show"
            />
            <span className="mt-1 block text-xs font-normal text-neutral-500">
              Shows &apos;X left&apos; when stock is at or below this number. Use 0 to
              hide it.
            </span>
          </label>
        </div>
      </div>
  );
}
export function ProductsEditor({
  userId,
  products,
  setProducts,
  onError,
  display,
  setDisplay,
}: {
  userId: string;
  products: ProductDraft[];
  setProducts: (p: ProductDraft[]) => void;
  onError: (msg: string) => void;
  /** Display tab settings (P1-10), from the form's settings JSON. */
  display?: ProductDisplaySettings;
  setDisplay?: (d: ProductDisplaySettings) => void;
}) {
  const resolvedDisplay: ResolvedProductDisplay = resolveProductDisplay({
    moq: 0,
    currency: "USD",
    seller_email_notify: true,
    product_display: display,
  });
  function update(idx: number, patch: Partial<ProductDraft>) {
    setProducts(products.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  }
  function updateVariant(idx: number, vIdx: number, patch: Partial<ProductVariant>) {
    const p = products[idx];
    update(idx, {
      variants: p.variants.map((x, j) => (j === vIdx ? { ...x, ...patch } : x)),
    });
  }
  function addVariant(idx: number) {
    const p = products[idx];
    update(idx, {
      variants: [...p.variants, { id: uid(), name: "", price_cents: p.price_cents } as ProductVariant],
    });
  }
  function addTier(idx: number) {
    const p = products[idx];
    update(idx, {
      pricing_tiers: [...p.pricing_tiers, { min_qty: 5, price_cents: p.price_cents } as PricingTier],
    });
  }
  // A fresh product starts blank (launch-test fix #2): empty name and
  // description, no label/badge, no variants or tiers, unlimited stock,
  // and the Sold goal OFF. (The sample-looking values in the launch
  // log were this editor's old placeholders, now neutral.)
  function addProduct() {
    setProducts([
      ...products,
      {
        name: "", description: "", image_url: "", image_urls: [], label: "", category: "",
        price_cents: 0, compare_at_cents: null, sale_price_cents: null,
        sale_ends_at: null, variants: [], pricing_tiers: [],
        stock_quantity: null, sort_order: products.length, is_active: true,
        volume_size: "", links: [], tags: [], sold_goal: null,
      },
    ]);
  }
  async function uploadPhoto(idx: number, file: File) {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const p = products[idx];
    const existing = p.image_urls ?? (p.image_url ? [p.image_url] : []);
    if (existing.length >= 8) {
      onError("Products can have at most 8 photos.");
      return;
    }
    const path = `${userId}/${uid()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { error } = await supabase.storage.from("product-images").upload(path, file);
    if (error) {
      onError(`Photo upload failed: ${error.message}`);
      return;
    }
    const { data } = supabase.storage.from("product-images").getPublicUrl(path);
    const urls = [...existing, data.publicUrl];
    update(idx, { image_urls: urls, image_url: urls[0] });
  }

  return (
    <section className={sectionCls}>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Products</h2>
        <button onClick={addProduct} className={addBtnCls}>
          Add product
        </button>
      </div>
      {setDisplay && (
        <ProductDisplayEditor display={display} setDisplay={setDisplay} />
      )}
      <div className="mt-4 space-y-4">
        {products.length === 0 && (
          <p className="text-sm text-neutral-500">No products yet.</p>
        )}
        {products.map((p, idx) => (
          <div key={idx} className="rounded-lg border border-neutral-200 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelCls}>
                Name
                <input value={p.name} onChange={(e) => update(idx, { name: e.target.value })} className={inputCls} placeholder="Product name" />
              </label>
              <label className={labelCls}>
                Label / badge (optional)
                <input value={p.label ?? ""} onChange={(e) => update(idx, { label: e.target.value })} className={inputCls} placeholder="e.g. New arrival" />
              </label>
            </div>
            <label className={`${labelCls} mt-3`}>
              Category
              <input value={p.category ?? ""} onChange={(e) => update(idx, { category: e.target.value })} className={inputCls} placeholder="e.g. Peptides, Apparel, Gift cards" />
              <span className="mt-1 block text-xs font-normal text-neutral-500">
                Products sharing a category name sit together: grouped under a category
                heading in the list layout, and on the same filterable shelf in the
                storefront layout. Products with no category list last.
              </span>
            </label>
            <label className={`${labelCls} mt-3`}>
              Description
              <input value={p.description ?? ""} onChange={(e) => update(idx, { description: e.target.value })} className={inputCls} />
            </label>
            <label className={`${labelCls} mt-3`}>
              Volume/Size
              <input value={p.volume_size ?? ""} onChange={(e) => update(idx, { volume_size: e.target.value })} className={inputCls} placeholder="e.g. 30 capsules, 10 ml" />
            </label>
            <div className="mt-3">
              <p className="text-sm font-medium">Tags</p>
              <div className="mt-1.5">
                <ProductTagsEditor
                  tags={p.tags ?? []}
                  onChange={(tags) => update(idx, { tags })}
                />
              </div>
            </div>
            <div className="mt-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={p.sold_goal != null}
                  onChange={(e) => update(idx, { sold_goal: e.target.checked ? 100 : null })}
                  className="h-4 w-4"
                />
                Sold goal
              </label>
              {p.sold_goal != null && (
                <label className={`${labelCls} mt-2`}>
                  Goal (units)
                  <input
                    type="number"
                    min="1"
                    value={p.sold_goal}
                    onChange={(e) =>
                      update(idx, {
                        sold_goal: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                      })
                    }
                    className={inputCls}
                  />
                </label>
              )}
              <p className="mt-1 text-xs text-neutral-500">
                Buyers see a sold/goal progress bar on this product, and the MOQ
                Progress block lists it in its per-product progress section. Sold
                counts come from placed orders (cancelled and returned orders do
                not count).
              </p>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className={`${labelCls} min-w-0`}>
                Price (USD)
                <MoneyInput cents={p.price_cents} onChange={(c) => update(idx, { price_cents: c ?? 0 })} />
              </label>
              <label className={`${labelCls} min-w-0`}>
                Sale price (optional)
                <MoneyInput cents={p.sale_price_cents} onChange={(c) => update(idx, { sale_price_cents: c })} placeholder="No sale" />
              </label>
              <label className={`${labelCls} min-w-0`}>
                Compare-at price (the struck-through &quot;was&quot;)
                <MoneyInput cents={p.compare_at_cents} onChange={(c) => update(idx, { compare_at_cents: c })} placeholder="None" />
              </label>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className={labelCls}>
                Sale ends (optional, shows a countdown)
                <input
                  type="datetime-local"
                  value={p.sale_ends_at ? p.sale_ends_at.slice(0, 16) : ""}
                  onChange={(e) =>
                    update(idx, { sale_ends_at: e.target.value ? new Date(e.target.value).toISOString() : null })
                  }
                  className={inputCls}
                />
              </label>
              <label className={labelCls}>
                Stock quantity (blank = unlimited)
                <input
                  type="number" min="0"
                  value={p.stock_quantity ?? ""}
                  onChange={(e) => update(idx, { stock_quantity: e.target.value === "" ? null : Number(e.target.value) })}
                  className={inputCls}
                />
              </label>
            </div>
            <div className="mt-3">
              <p className="text-sm font-medium">
                Photos {(p.image_urls ?? (p.image_url ? [p.image_url] : [])).length}/8
              </p>
              <p className="mt-0.5 text-xs text-neutral-500">
                The first photo is the cover. With 2 or more, buyers get arrows, dots, and a
                click-to-enlarge lightbox on the form and in the store.
              </p>
              <div className="mt-2 space-y-2">
                {(p.image_urls ?? (p.image_url ? [p.image_url] : [])).map((url, imgIdx, arr) => (
                  <div key={imgIdx} className="flex items-center gap-2">
                    {url.trim() ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={url} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
                    ) : (
                      // Launch-test fix #3: an empty slot is a neutral
                      // placeholder, never a broken-image icon.
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-neutral-100 text-[10px] font-medium text-neutral-400">
                        No image
                      </span>
                    )}
                    <input
                      value={url}
                      onChange={(e) => {
                        const urls = arr.map((u, j) => (j === imgIdx ? e.target.value : u));
                        update(idx, { image_urls: urls, image_url: urls[0] ?? null });
                      }}
                      className={`${inputCls} min-w-0 flex-1`}
                      placeholder="Paste an image URL"
                      aria-label={`Photo ${imgIdx + 1} image URL`}
                      title={url || "Paste an image URL"}
                    />
                    <button
                      type="button"
                      onClick={(e) =>
                        (
                          e.currentTarget.parentElement?.querySelector("input") as HTMLInputElement | null
                        )?.blur()
                      }
                      className="shrink-0 rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm font-medium hover:bg-neutral-50"
                    >
                      Apply
                    </button>
                    {imgIdx === 0 && (
                      <span className="shrink-0 rounded-full bg-neutral-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                        Cover
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const urls = arr.filter((_, j) => j !== imgIdx);
                        update(idx, { image_urls: urls, image_url: urls[0] ?? null });
                      }}
                      className="shrink-0 text-sm font-medium text-red-600"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <label className="cursor-pointer rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50">
                  Upload photo
                  <input
                    type="file" accept="image/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPhoto(idx, f); e.target.value = ""; }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const arr = p.image_urls ?? (p.image_url ? [p.image_url] : []);
                    if (arr.length >= 8) {
                      onError("Products can have at most 8 photos.");
                      return;
                    }
                    update(idx, { image_urls: [...arr, ""], image_url: arr[0] ?? p.image_url });
                  }}
                  className="text-sm font-medium text-emerald-700 underline"
                >
                  Add image URL
                </button>
                {(p.image_urls ?? []).length === 0 && !p.image_url && (
                  <span className="text-xs text-neutral-500">Optional. No photo shows a clean placeholder card.</span>
                )}
              </div>
            </div>

            <div className="mt-3">
              <p className="text-sm font-medium">Links {(p.links ?? []).length}/8</p>
              <div className="mt-2 space-y-2">
                {(p.links ?? []).map((link, linkIdx) => (
                  <div key={linkIdx} className="flex items-center gap-2">
                    <input
                      value={link}
                      onChange={(e) =>
                        update(idx, {
                          links: (p.links ?? []).map((u, j) => (j === linkIdx ? e.target.value : u)),
                        })
                      }
                      className={inputCls}
                      placeholder="https://..."
                      aria-label={`Link ${linkIdx + 1}`}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        update(idx, { links: (p.links ?? []).filter((_, j) => j !== linkIdx) })
                      }
                      className="shrink-0 text-sm font-medium text-red-600"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  if ((p.links ?? []).length >= 8) {
                    onError("Products can have at most 8 links.");
                    return;
                  }
                  update(idx, { links: [...(p.links ?? []), ""] });
                }}
                className="mt-2 text-sm font-medium text-emerald-700 underline"
              >
                Add link
              </button>
            </div>

            <div className="mt-3 grid gap-4 lg:grid-cols-2">
              <div>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Variants / options</p>
                  <button onClick={() => addVariant(idx)} className="text-sm font-medium text-emerald-700 underline">Add variant</button>
                </div>
                <p className="mt-0.5 text-xs text-neutral-500">
                  Add sizes or options, set prices, and keep an eye on stock. Leave stock
                  empty (or flip ∞ on) for unlimited.
                </p>
                <div className="space-y-3">
                  {p.variants.map((v, vIdx) => (
                    <VariantRowEditor
                      key={v.id}
                      variant={v}
                      onChange={(patch) => updateVariant(idx, vIdx, patch)}
                      onRemove={() =>
                        update(idx, { variants: p.variants.filter((_, j) => j !== vIdx) })
                      }
                    />
                  ))}
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Bulk pricing tiers</p>
                  <button onClick={() => addTier(idx)} className="text-sm font-medium text-emerald-700 underline">Add tier</button>
                </div>
                {p.pricing_tiers.map((t, tIdx) => {
                  // Round 3 (#33): product tiers carry the same discount
                  // kinds as the per-variant tiers. A tier with no kind
                  // is the legacy fixed unit price ("$ each").
                  const kind = productTierKind(t);
                  const patchTier = (patch: Partial<PricingTier>) =>
                    update(idx, {
                      pricing_tiers: p.pricing_tiers.map((x, j) => (j === tIdx ? { ...x, ...patch } : x)),
                    });
                  const changeKind = (next: ProductBulkTierKind) => {
                    // Seed the newly active value field so the row is
                    // never left pricing from an empty field.
                    const patch: Partial<PricingTier> = { kind: next };
                    if (next === "fixed_price" && t.price_cents == null)
                      patch.price_cents = p.price_cents;
                    if (next === "percent" && t.value == null) patch.value = 10;
                    if ((next === "fixed_each" || next === "fixed_total") && t.value == null)
                      patch.value = 500;
                    patchTier(patch);
                  };
                  return (
                    <div key={tIdx} className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-sm text-neutral-500">Buy</span>
                      <input type="number" min="2" value={t.min_qty} onChange={(e) => patchTier({ min_qty: Number(e.target.value) })} className={`${inputCls} max-w-20`} aria-label="Buy quantity" />
                      <span className="text-sm text-neutral-500">+</span>
                      {kind === "percent" ? (
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={t.value ?? 0}
                          onChange={(e) => patchTier({ value: Number(e.target.value) })}
                          className={`${inputCls} max-w-20`}
                          aria-label="Discount percent"
                        />
                      ) : kind === "fixed_price" ? (
                        <div className="max-w-32 flex-1">
                          <MoneyInput cents={t.price_cents ?? 0} onChange={(c) => patchTier({ price_cents: c ?? 0 })} />
                        </div>
                      ) : (
                        <div className="max-w-32 flex-1">
                          <MoneyInput cents={t.value ?? 0} onChange={(c) => patchTier({ value: c ?? 0 })} />
                        </div>
                      )}
                      <select
                        value={kind}
                        onChange={(e) => changeKind(e.target.value as ProductBulkTierKind)}
                        className={`${inputCls} max-w-40`}
                        aria-label="Discount kind"
                      >
                        {PRODUCT_BULK_KIND_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <button onClick={() => update(idx, { pricing_tiers: p.pricing_tiers.filter((_, j) => j !== tIdx) })} className="px-2 text-sm text-red-600">Remove</button>
                    </div>
                  );
                })}
                {p.pricing_tiers.length > 0 && (
                  <p className="mt-2 text-xs text-neutral-500">
                    Product tiers are the base discount for every line of this product:
                    they set the unit price first, then a variant&apos;s own bulk tiers
                    come off the top.
                  </p>
                )}
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={p.is_active} onChange={(e) => update(idx, { is_active: e.target.checked })} className="h-4 w-4" />
                Active (visible to buyers)
              </label>
              <button onClick={() => setProducts(products.filter((_, i) => i !== idx))} className="text-sm font-medium text-red-600">
                Remove product
              </button>
            </div>
          </div>
        ))}
      </div>
      {products.length > 0 && (
        <div className="mt-4">
          <button onClick={addProduct} className={addBtnCls}>
            Add product
          </button>
        </div>
      )}
    </section>
  );
}

// ----------------------------------------------------------------- shipping
export function ShippingEditor({
  options,
  setOptions,
}: {
  options: ShippingDraft[];
  setOptions: (o: ShippingDraft[]) => void;
}) {
  function update(idx: number, patch: Partial<ShippingDraft>) {
    setOptions(options.map((o, i) => (i === idx ? { ...o, ...patch } : o)));
  }
  return (
    <section className={sectionCls}>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Shipping options</h2>
        <button
          onClick={() => setOptions([...options, { name: "", description: "", price_cents: 0, sort_order: options.length, is_active: true }])}
          className={addBtnCls}
        >
          Add option
        </button>
      </div>
      <p className="mt-1 text-sm text-neutral-500">Buyers pick one at checkout. Leave empty for no shipping choice (for example, local pickup arranged by DM).</p>
      <div className="mt-4 space-y-3">
        {options.map((o, idx) => (
          <div key={idx} className="flex flex-wrap items-end gap-2 rounded-lg border border-neutral-200 p-3">
            <label className={`${labelCls} flex-1 min-w-40`}>
              Name
              <input value={o.name} onChange={(e) => update(idx, { name: e.target.value })} className={inputCls} placeholder="Standard shipping" />
            </label>
            <label className={`${labelCls} flex-1 min-w-40`}>
              Description
              <input value={o.description ?? ""} onChange={(e) => update(idx, { description: e.target.value })} className={inputCls} placeholder="3-5 business days" />
            </label>
            <label className={`${labelCls} w-32`}>
              Price (USD)
              <MoneyInput cents={o.price_cents} onChange={(c) => update(idx, { price_cents: c ?? 0 })} />
            </label>
            <button onClick={() => setOptions(options.filter((_, i) => i !== idx))} className="px-2 py-2 text-sm font-medium text-red-600">Remove</button>
          </div>
        ))}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ coupons
const COUPON_KIND_OPTIONS: { value: CouponKind; label: string }[] = [
  { value: "percent", label: "Percent off entire order" },
  { value: "fixed", label: "Fixed amount off entire order" },
  { value: "percent_products", label: "Percent off selected products" },
  { value: "fixed_products", label: "Fixed amount off each selected item" },
  { value: "percent_highest", label: "Percent off highest-priced item" },
  { value: "buy_x_get_y", label: "Buy X, get Y" },
];

function blankCouponDraft(fields?: Partial<Coupon>): CouponDraft {
  return {
    ...newCouponFields(),
    uses: 0,
    budget_used_cents: 0,
    ...(fields ?? {}),
    code: generateCouponCode(),
  };
}

function draftToCoupon(c: CouponDraft, idx: number): Coupon {
  const base = newCouponFields();
  return {
    id: c.id ?? `draft-coupon-${idx}`,
    form_id: "draft",
    code: c.code ?? "",
    name: c.name ?? null,
    campaign_name: c.campaign_name ?? null,
    kind: c.kind ?? base.kind,
    value: c.value ?? base.value,
    product_ids: c.product_ids ?? [],
    buy_qty: c.buy_qty ?? null,
    get_qty: c.get_qty ?? null,
    get_percent: c.get_percent ?? null,
    shipping_discount_kind: c.shipping_discount_kind ?? "none",
    shipping_discount_value: c.shipping_discount_value ?? 0,
    min_subtotal_cents: c.min_subtotal_cents ?? null,
    min_items: c.min_items ?? null,
    max_uses: c.max_uses ?? null,
    uses: c.uses ?? 0,
    per_customer_limit: c.per_customer_limit ?? null,
    first_order_only: c.first_order_only ?? false,
    max_discount_cents: c.max_discount_cents ?? null,
    discount_budget_cents: c.discount_budget_cents ?? null,
    budget_used_cents: c.budget_used_cents ?? 0,
    stacking_mode: c.stacking_mode ?? "stackable",
    expires_at: c.expires_at ?? null,
    is_active: c.is_active ?? true,
  };
}

function draftToProduct(p: ProductDraft, idx: number): Product {
  return {
    id: p.id ?? `draft-product-${idx}`,
    form_id: "draft",
    name: p.name ?? "",
    description: p.description ?? null,
    image_url: p.image_url ?? null,
    image_urls: p.image_urls ?? [],
    label: p.label ?? null,
    category: p.category ?? null,
    price_cents: p.price_cents ?? 0,
    compare_at_cents: p.compare_at_cents ?? null,
    sale_price_cents: p.sale_price_cents ?? null,
    sale_ends_at: p.sale_ends_at ?? null,
    variants: p.variants ?? [],
    pricing_tiers: p.pricing_tiers ?? [],
    stock_quantity: p.stock_quantity ?? null,
    sort_order: p.sort_order ?? idx,
    is_active: p.is_active ?? true,
    volume_size: p.volume_size ?? null,
    links: p.links ?? [],
    tags: p.tags ?? [],
    sold_goal: p.sold_goal ?? null,
  };
}

function couponReviewLine(c: CouponDraft, idx: number, products: ProductDraft[]): string {
  const sampleProducts = products
    .map((p, i) => ({ draft: p, product: draftToProduct(p, i) }))
    .filter(({ draft }) => draft.is_active !== false && (draft.name ?? "").trim() !== "");
  if (sampleProducts.length === 0) {
    return "Review before saving: add a named product to preview this coupon against sample items.";
  }
  const coupon = draftToCoupon(c, idx);
  const scoped =
    coupon.kind === "percent_products" ||
    coupon.kind === "fixed_products" ||
    coupon.kind === "buy_x_get_y";
  const items: { product_id: string; variant_id: string | null; quantity: number }[] = [];
  if (scoped && coupon.product_ids.length > 0) {
    for (const { product } of sampleProducts) {
      if (!coupon.product_ids.includes(product.id)) continue;
      items.push({
        product_id: product.id,
        variant_id: null,
        quantity:
          coupon.kind === "buy_x_get_y"
            ? (coupon.buy_qty ?? 1) + (coupon.get_qty ?? 1)
            : 2,
      });
    }
  }
  if (items.length === 0) {
    sampleProducts.slice(0, 2).forEach(({ product }, i) => {
      items.push({ product_id: product.id, variant_id: null, quantity: i === 0 ? 2 : 1 });
    });
  }
  if (coupon.min_items != null) {
    const totalQty = items.reduce((s, i) => s + i.quantity, 0);
    if (totalQty < coupon.min_items && items.length > 0) {
      items[0] = { ...items[0], quantity: items[0].quantity + (coupon.min_items - totalQty) };
    }
  }
  const byId = new Map(sampleProducts.map(({ product }) => [product.id, product]));
  const cartLabel = items
    .map((i) => `${i.quantity} × ${byId.get(i.product_id)?.name ?? "item"}`)
    .join(", ");
  const result = priceOrder({
    products: sampleProducts.map(({ product }) => product),
    items,
    coupons: [coupon],
  });
  if (result.coupon_error) {
    return `Review before saving: on a sample cart (${cartLabel}), this coupon does not apply: ${result.coupon_error}`;
  }
  const discount =
    result.coupon_discount_cents + result.coupon_shipping_discount_cents;
  const before = result.total_cents + discount;
  return `Review before saving: sample cart ${cartLabel} = ${formatMoney(before)}. This coupon takes -${formatMoney(discount)}, new total ${formatMoney(result.total_cents)}.`;
}

export function CouponsEditor({
  coupons,
  setCoupons,
  products,
  allowMultiple,
  setAllowMultiple,
}: {
  coupons: CouponDraft[];
  setCoupons: (c: CouponDraft[]) => void;
  products: ProductDraft[];
  allowMultiple: boolean;
  setAllowMultiple: (b: boolean) => void;
}) {
  function update(idx: number, patch: Partial<CouponDraft>) {
    setCoupons(coupons.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  }
  function addFromTemplate(key: string) {
    const template = COUPON_TEMPLATES.find((t) => t.key === key);
    if (!template) return;
    setCoupons([
      ...coupons,
      blankCouponDraft({ ...template.fields, name: template.label }),
    ]);
  }
  function duplicate(idx: number) {
    const c = coupons[idx];
    const copy: CouponDraft = {
      ...c,
      code: generateCouponCode(),
      name: c.name ? `${c.name} (copy)` : null,
      uses: 0,
      budget_used_cents: 0,
    };
    delete copy.id;
    setCoupons([...coupons.slice(0, idx + 1), copy, ...coupons.slice(idx + 1)]);
  }
  function toggleProduct(idx: number, productId: string, checked: boolean) {
    const c = coupons[idx];
    const current = c.product_ids ?? [];
    update(idx, {
      product_ids: checked
        ? [...current, productId]
        : current.filter((id) => id !== productId),
    });
  }
  return (
    <section className={sectionCls}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Coupons</h2>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value=""
            onChange={(e) => addFromTemplate(e.target.value)}
            className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm"
            aria-label="Add coupon from template"
          >
            <option value="" disabled>
              Add from template…
            </option>
            {COUPON_TEMPLATES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
          <button
            onClick={() => setCoupons([...coupons, blankCouponDraft()])}
            className={addBtnCls}
          >
            Add coupon
          </button>
        </div>
      </div>
      <label className="mt-4 flex items-start gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={allowMultiple}
          onChange={(e) => setAllowMultiple(e.target.checked)}
          className="mt-0.5 h-4 w-4"
        />
        <span>
          Allow multiple coupon codes
          <span className="mt-0.5 block text-xs font-normal text-neutral-500">
            When off, applying a new coupon replaces the current one.
            {allowMultiple ? " Buyers can apply up to 5 codes per order." : ""}
          </span>
        </span>
      </label>
      <div className="mt-4 space-y-3">
        {coupons.map((c, idx) => {
          const coupon = draftToCoupon(c, idx);
          const scoped =
            c.kind === "percent_products" ||
            c.kind === "fixed_products" ||
            c.kind === "buy_x_get_y";
          const percentValue =
            c.kind === "percent" ||
            c.kind === "percent_products" ||
            c.kind === "percent_highest";
          return (
            <div key={idx} className="rounded-lg border border-neutral-200 p-3">
              <p className="text-sm">
                <span className="font-semibold">{c.name || c.code || "Untitled coupon"}</span>{" "}
                <span className="text-neutral-500">
                  ({c.code || "no code"}) — {describeCoupon(coupon)} (
                  {c.max_uses
                    ? `${c.uses ?? 0}/${c.max_uses} used`
                    : "unlimited"}
                  )
                  {c.is_active ? "" : " — paused"}
                </span>
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className={`${labelCls} min-w-0`}>
                  Name (optional)
                  <input
                    value={c.name ?? ""}
                    onChange={(e) => update(idx, { name: e.target.value || null })}
                    className={inputCls}
                    placeholder="Audit 10"
                  />
                  <span className="mt-1 block text-xs font-normal text-neutral-500">
                    Seller-facing only: buyers never see this name. They do see the code
                    itself when they apply it at checkout.
                  </span>
                </label>
                <label className={`${labelCls} min-w-0`}>
                  Code
                  <input
                    value={c.code}
                    onChange={(e) => update(idx, { code: e.target.value.toUpperCase() })}
                    className={`${inputCls} font-mono`}
                    placeholder="GROUP10"
                  />
                  <span className="mt-1 block text-xs font-normal text-neutral-500">
                    One code per coupon. Duplicate the coupon for another code.
                  </span>
                </label>
                <label className={`${labelCls} min-w-0`}>
                  Campaign (optional)
                  <input
                    value={c.campaign_name ?? ""}
                    onChange={(e) => update(idx, { campaign_name: e.target.value || null })}
                    className={inputCls}
                    placeholder="Holiday drive"
                  />
                </label>
                <label className={`${labelCls} min-w-0`}>
                  Type
                  <select
                    value={c.kind}
                    onChange={(e) => update(idx, { kind: e.target.value as CouponKind })}
                    className={inputCls}
                  >
                    {COUPON_KIND_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {c.kind === "buy_x_get_y" ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <label className={labelCls}>
                    Buy quantity
                    <input
                      type="number"
                      min="1"
                      value={c.buy_qty ?? ""}
                      onChange={(e) =>
                        update(idx, { buy_qty: e.target.value === "" ? null : Number(e.target.value) })
                      }
                      className={inputCls}
                    />
                  </label>
                  <label className={labelCls}>
                    Get quantity
                    <input
                      type="number"
                      min="1"
                      value={c.get_qty ?? ""}
                      onChange={(e) =>
                        update(idx, { get_qty: e.target.value === "" ? null : Number(e.target.value) })
                      }
                      className={inputCls}
                    />
                  </label>
                  <label className={labelCls}>
                    Get percent off (100 = free)
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={c.get_percent ?? 100}
                      onChange={(e) =>
                        update(idx, { get_percent: e.target.value === "" ? null : Number(e.target.value) })
                      }
                      className={inputCls}
                    />
                  </label>
                </div>
              ) : (
                <div className="mt-3 grid gap-3 sm:grid-cols-4">
                  <label className={labelCls}>
                    {percentValue ? "Percent off (1-100)" : "Amount off (USD)"}
                    {percentValue ? (
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={c.value}
                        onChange={(e) => update(idx, { value: Number(e.target.value) })}
                        className={inputCls}
                      />
                    ) : (
                      <MoneyInput cents={c.value} onChange={(v) => update(idx, { value: v ?? 0 })} />
                    )}
                  </label>
                  <label className={labelCls}>
                    Shipping discount
                    <select
                      value={c.shipping_discount_kind ?? "none"}
                      onChange={(e) =>
                        update(idx, {
                          shipping_discount_kind: e.target.value as CouponShippingDiscountKind,
                        })
                      }
                      className={inputCls}
                    >
                      <option value="none">None</option>
                      <option value="percent">Percent off shipping</option>
                      <option value="fixed">Fixed amount off shipping</option>
                      <option value="free">Free shipping</option>
                    </select>
                  </label>
                  {(c.shipping_discount_kind === "percent" ||
                    c.shipping_discount_kind === "fixed") && (
                    <label className={labelCls}>
                      {c.shipping_discount_kind === "percent"
                        ? "Shipping percent off (1-100)"
                        : "Shipping amount off (USD)"}
                      {c.shipping_discount_kind === "percent" ? (
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={c.shipping_discount_value ?? 0}
                          onChange={(e) =>
                            update(idx, { shipping_discount_value: Number(e.target.value) })
                          }
                          className={inputCls}
                        />
                      ) : (
                        <MoneyInput
                          cents={c.shipping_discount_value ?? 0}
                          onChange={(v) => update(idx, { shipping_discount_value: v ?? 0 })}
                        />
                      )}
                    </label>
                  )}
                </div>
              )}
              {c.kind !== "buy_x_get_y" &&
                (c.shipping_discount_kind === "none" || c.shipping_discount_kind === "free") && null}

              {scoped && (
                <div className="mt-3 rounded-lg border border-neutral-200 p-3">
                  <p className="text-sm font-medium">Applies to these products</p>
                  <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                    {products.map((p) =>
                      p.id ? (
                        <label key={p.id} className="flex items-center gap-2 text-sm font-normal">
                          <input
                            type="checkbox"
                            checked={(c.product_ids ?? []).includes(p.id)}
                            onChange={(e) => toggleProduct(idx, p.id as string, e.target.checked)}
                            className="h-4 w-4"
                          />
                          {p.name || "Untitled product"}
                        </label>
                      ) : (
                        <p key={p.name || "new"} className="text-sm font-normal text-neutral-500">
                          {p.name || "Untitled product"} (save the form first to select it)
                        </p>
                      ),
                    )}
                    {products.length === 0 && (
                      <p className="text-sm font-normal text-neutral-500">
                        No products yet. Add products, save, then pick them here.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                <label className={labelCls}>
                  Min purchase (USD, optional)
                  <MoneyInput
                    cents={c.min_subtotal_cents}
                    onChange={(v) => update(idx, { min_subtotal_cents: v })}
                    placeholder="None"
                  />
                </label>
                <label className={labelCls}>
                  Min eligible items (optional)
                  <input
                    type="number"
                    min="1"
                    value={c.min_items ?? ""}
                    onChange={(e) =>
                      update(idx, { min_items: e.target.value === "" ? null : Number(e.target.value) })
                    }
                    className={inputCls}
                  />
                </label>
                <label className={labelCls}>
                  Max uses (optional)
                  <input
                    type="number"
                    min="1"
                    value={c.max_uses ?? ""}
                    onChange={(e) =>
                      update(idx, { max_uses: e.target.value === "" ? null : Number(e.target.value) })
                    }
                    className={inputCls}
                  />
                </label>
                <label className={labelCls}>
                  Per-customer limit (optional)
                  <input
                    type="number"
                    min="1"
                    value={c.per_customer_limit ?? ""}
                    onChange={(e) =>
                      update(idx, {
                        per_customer_limit: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    className={inputCls}
                  />
                </label>
                <label className={labelCls}>
                  Max discount per order (USD, optional)
                  <MoneyInput
                    cents={c.max_discount_cents}
                    onChange={(v) => update(idx, { max_discount_cents: v })}
                    placeholder="None"
                  />
                </label>
                <label className={labelCls}>
                  Total discount budget (USD, optional)
                  <MoneyInput
                    cents={c.discount_budget_cents}
                    onChange={(v) => update(idx, { discount_budget_cents: v })}
                    placeholder="None"
                  />
                  {c.discount_budget_cents != null && (
                    <span className="mt-1 block text-xs font-normal text-neutral-500">
                      Used {formatMoney(c.budget_used_cents ?? 0)} of{" "}
                      {formatMoney(c.discount_budget_cents)}.
                    </span>
                  )}
                </label>
                <label className={labelCls}>
                  Stacking
                  <select
                    value={c.stacking_mode ?? "stackable"}
                    onChange={(e) =>
                      update(idx, {
                        stacking_mode: e.target.value as "stackable" | "exclusive",
                      })
                    }
                    className={inputCls}
                  >
                    <option value="stackable">Can combine with other codes</option>
                    <option value="exclusive">Exclusive: cannot combine</option>
                  </select>
                </label>
                <label className={labelCls}>
                  Expires (optional)
                  <input
                    type="datetime-local"
                    value={c.expires_at ? c.expires_at.slice(0, 16) : ""}
                    onChange={(e) =>
                      update(idx, {
                        expires_at: e.target.value ? new Date(e.target.value).toISOString() : null,
                      })
                    }
                    className={inputCls}
                  />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={c.is_active}
                    onChange={(e) => update(idx, { is_active: e.target.checked })}
                    className="h-4 w-4"
                  />
                  Active (uncheck to pause)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={c.first_order_only ?? false}
                    onChange={(e) => update(idx, { first_order_only: e.target.checked })}
                    className="h-4 w-4"
                  />
                  First order only
                </label>
                <div className="flex gap-3">
                  <button
                    onClick={() => duplicate(idx)}
                    className="text-sm font-medium text-neutral-700 underline"
                  >
                    Duplicate
                  </button>
                  <button
                    onClick={() => setCoupons(coupons.filter((_, i) => i !== idx))}
                    className="text-sm font-medium text-red-600"
                  >
                    Remove
                  </button>
                </div>
              </div>
              <p className="mt-3 rounded-lg bg-neutral-50 px-3 py-2 text-sm text-neutral-600">
                {couponReviewLine(c, idx, products)}
              </p>
            </div>
          );
        })}
        {coupons.length === 0 && <p className="text-sm text-neutral-500">No coupons.</p>}
      </div>
    </section>
  );
}

// --------------------------------------------------------------- promotions
export function PromotionsEditor({
  promotions,
  setPromotions,
  products,
}: {
  promotions: PromoDraft[];
  setPromotions: (p: PromoDraft[]) => void;
  products: ProductDraft[];
}) {
  function update(idx: number, patch: Partial<PromoDraft>) {
    setPromotions(promotions.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  }
  function updateConfig(idx: number, patch: Partial<PromoDraft["config"]>) {
    const p = promotions[idx];
    update(idx, { config: { ...p.config, ...patch } });
  }
  const namedProducts = products.filter((p) => p.id);
  return (
    <section className={sectionCls}>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Promotions</h2>
        <button
          onClick={() => setPromotions([...promotions, { name: "", kind: "product_percent", config: { percent: 10 }, excluded_product_ids: [], is_active: true }])}
          className={addBtnCls}
        >
          Add promotion
        </button>
      </div>
      <p className="mt-1 text-sm text-neutral-500">
        Promotions apply automatically. Note: product targeting needs saved products, so add products and save once before targeting them here.
      </p>
      <div className="mt-4 space-y-3">
        {promotions.map((p, idx) => (
          <div key={idx} className="rounded-lg border border-neutral-200 p-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className={labelCls}>
                Name (shown to buyers)
                <input value={p.name} onChange={(e) => update(idx, { name: e.target.value })} className={inputCls} placeholder="Buy 2 get 1 free" />
              </label>
              <label className={labelCls}>
                Type
                <select value={p.kind} onChange={(e) => update(idx, { kind: e.target.value as PromoDraft["kind"] })} className={inputCls}>
                  <option value="product_percent">Percent off one product</option>
                  <option value="buy_x_get_y">Buy X get Y</option>
                  <option value="bundle">Bundle price</option>
                </select>
              </label>
              <label className={labelCls}>
                Excluded products (never discounted by this promo)
                <select
                  multiple
                  value={p.excluded_product_ids ?? []}
                  onChange={(e) => update(idx, { excluded_product_ids: Array.from(e.target.selectedOptions).map((o) => o.value) })}
                  className={inputCls}
                >
                  {namedProducts.map((prod) => (
                    <option key={prod.id} value={prod.id}>{prod.name}</option>
                  ))}
                </select>
              </label>
            </div>
            {p.kind === "product_percent" && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className={labelCls}>
                  Product
                  <select value={p.config.product_id ?? ""} onChange={(e) => updateConfig(idx, { product_id: e.target.value })} className={inputCls}>
                    <option value="">Select a saved product...</option>
                    {namedProducts.map((prod) => (
                      <option key={prod.id} value={prod.id}>{prod.name}</option>
                    ))}
                  </select>
                </label>
                <label className={labelCls}>
                  Percent off
                  <input type="number" min="1" max="100" value={p.config.percent ?? 10} onChange={(e) => updateConfig(idx, { percent: Number(e.target.value) })} className={inputCls} />
                </label>
              </div>
            )}
            {p.kind === "buy_x_get_y" && (
              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                <label className={labelCls}>
                  Product
                  <select value={p.config.product_id ?? ""} onChange={(e) => updateConfig(idx, { product_id: e.target.value })} className={inputCls}>
                    <option value="">Select a saved product...</option>
                    {namedProducts.map((prod) => (
                      <option key={prod.id} value={prod.id}>{prod.name}</option>
                    ))}
                  </select>
                </label>
                <label className={labelCls}>
                  Buy quantity
                  <input type="number" min="1" value={p.config.buy_qty ?? 2} onChange={(e) => updateConfig(idx, { buy_qty: Number(e.target.value) })} className={inputCls} />
                </label>
                <label className={labelCls}>
                  Get quantity
                  <input type="number" min="1" value={p.config.get_qty ?? 1} onChange={(e) => updateConfig(idx, { get_qty: Number(e.target.value) })} className={inputCls} />
                </label>
                <label className={labelCls}>
                  Get discount % (100 = free)
                  <input type="number" min="1" max="100" value={p.config.get_percent ?? 100} onChange={(e) => updateConfig(idx, { get_percent: Number(e.target.value) })} className={inputCls} />
                </label>
              </div>
            )}
            {p.kind === "bundle" && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className={labelCls}>
                  Products in the bundle
                  <select
                    multiple
                    value={p.config.product_ids ?? []}
                    onChange={(e) => updateConfig(idx, { product_ids: Array.from(e.target.selectedOptions).map((o) => o.value) })}
                    className={inputCls}
                  >
                    {namedProducts.map((prod) => (
                      <option key={prod.id} value={prod.id}>{prod.name}</option>
                    ))}
                  </select>
                </label>
                <label className={labelCls}>
                  Bundle price for one of each (USD)
                  <MoneyInput cents={p.config.bundle_price_cents ?? null} onChange={(c) => updateConfig(idx, { bundle_price_cents: c ?? undefined })} />
                </label>
              </div>
            )}
            <div className="mt-3 flex items-center justify-between">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={p.is_active} onChange={(e) => update(idx, { is_active: e.target.checked })} className="h-4 w-4" />
                Active
              </label>
              <button onClick={() => setPromotions(promotions.filter((_, i) => i !== idx))} className="text-sm font-medium text-red-600">Remove</button>
            </div>
          </div>
        ))}
        {promotions.length === 0 && <p className="text-sm text-neutral-500">No promotions.</p>}
      </div>
    </section>
  );
}

// ------------------------------------------------------------- form-wide sale
/**
 * The Sales section (P0-5), mirroring the reference Products > Sales tab
 * (audit 2026-12-17 section 4): one form-wide sale with a name, a
 * starts/ends window, subtotal and quantity tiers, a rule for how it
 * combines with product/variant promos, a coupon gate, and a
 * free-shipping threshold. The config lives in settings.sale and saves
 * with the rest of the form; pricing is lib/pricing.ts.
 */
export function SalesEditor({
  sale,
  setSale,
}: {
  sale: FormSale | undefined;
  setSale: (s: FormSale) => void;
}) {
  const current: FormSale = { ...DEFAULT_FORM_SALE, ...(sale ?? {}) };
  function update(patch: Partial<FormSale>) {
    setSale({ ...current, ...patch });
  }
  function updateSubtotalTier(idx: number, patch: Partial<SaleSubtotalTier>) {
    update({
      subtotal_tiers: current.subtotal_tiers.map((t, i) => (i === idx ? { ...t, ...patch } : t)),
    });
  }
  function updateQuantityTier(idx: number, patch: Partial<SaleQuantityTier>) {
    update({
      quantity_tiers: current.quantity_tiers.map((t, i) => (i === idx ? { ...t, ...patch } : t)),
    });
  }
  const tierValue = (
    tier: { kind: "percent" | "fixed"; value: number },
    onChange: (patch: { kind: "percent" | "fixed"; value: number }) => void,
  ) => (
    <div className="grid grid-cols-2 gap-2">
      <select
        value={tier.kind}
        onChange={(e) => onChange({ kind: e.target.value as "percent" | "fixed", value: tier.value })}
        className={inputCls}
        aria-label="Discount type"
      >
        <option value="percent">% off</option>
        <option value="fixed">$ off</option>
      </select>
      {tier.kind === "percent" ? (
        <input
          type="number"
          min="0"
          max="100"
          value={tier.value}
          onChange={(e) => onChange({ kind: tier.kind, value: Number(e.target.value) })}
          className={inputCls}
          aria-label="Percent off"
        />
      ) : (
        <MoneyInput cents={tier.value} onChange={(v) => onChange({ kind: tier.kind, value: v ?? 0 })} />
      )}
    </div>
  );

  return (
    <section className={sectionCls}>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Form-wide sale</h2>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={current.active}
            onChange={(e) => update({ active: e.target.checked })}
            className="h-4 w-4"
          />
          Form-wide sale active
        </label>
      </div>
      <p className="mt-1 text-sm text-neutral-500">
        One sale for the whole form, on top of (or instead of) product promos. Buyers see the
        sale name and its discount as their own lines in the order summary.
      </p>

      {current.active && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={labelCls}>
              Sale name (shown to buyers)
              <input
                value={current.name}
                onChange={(e) => update({ name: e.target.value })}
                className={inputCls}
                placeholder="July 4th Sale"
              />
            </label>
            <label className={labelCls}>
              Starts (optional)
              <input
                type="datetime-local"
                value={current.starts_at ? current.starts_at.slice(0, 16) : ""}
                onChange={(e) =>
                  update({ starts_at: e.target.value ? new Date(e.target.value).toISOString() : null })
                }
                className={inputCls}
              />
            </label>
            <label className={labelCls}>
              Ends (optional)
              <input
                type="datetime-local"
                value={current.ends_at ? current.ends_at.slice(0, 16) : ""}
                onChange={(e) =>
                  update({ ends_at: e.target.value ? new Date(e.target.value).toISOString() : null })
                }
                className={inputCls}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelCls}>
              When product/variant promos also match
              <select
                value={current.promo_interaction}
                onChange={(e) =>
                  update({ promo_interaction: e.target.value as FormSale["promo_interaction"] })
                }
                className={inputCls}
              >
                <option value="better">Keep only the better discount</option>
                <option value="stack">Stack</option>
                <option value="replace">Replace</option>
              </select>
              <span className="mt-1 block text-xs font-normal text-neutral-500">
                Better: the buyer gets whichever path is cheaper, catalog promos or this sale
                alone. Stack: tiers apply to the post-promo subtotal, on top of promos. Replace:
                this sale wipes out product sale prices, bulk tiers, and promotions.
              </span>
            </label>
            <label className="flex items-start gap-2 pt-6 text-sm font-medium">
              <input
                type="checkbox"
                checked={current.allow_coupons}
                onChange={(e) => update({ allow_coupons: e.target.checked })}
                className="mt-0.5 h-4 w-4"
              />
              <span>
                Allow coupons and advanced offers while this sale applies
                <span className="mt-0.5 block text-xs font-normal text-neutral-500">
                  Off: coupon codes are refused while the sale is live.
                </span>
              </span>
            </label>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Subtotal tiers</h3>
              <button
                onClick={() =>
                  update({
                    subtotal_tiers: [
                      ...current.subtotal_tiers,
                      { threshold_cents: 5000, kind: "percent", value: 10 },
                    ],
                  })
                }
                className={addBtnCls}
              >
                Add tier
              </button>
            </div>
            <div className="mt-2 space-y-2">
              {current.subtotal_tiers.map((t, idx) => (
                <div key={idx} className="grid items-end gap-3 rounded-lg border border-neutral-200 p-3 sm:grid-cols-[1fr_1fr_auto]">
                  <label className={labelCls}>
                    Spend at least (USD)
                    <MoneyInput cents={t.threshold_cents} onChange={(v) => updateSubtotalTier(idx, { threshold_cents: v ?? 0 })} />
                  </label>
                  <label className={labelCls}>
                    Get
                    {tierValue(t, (patch) => updateSubtotalTier(idx, patch))}
                  </label>
                  <button
                    onClick={() => update({ subtotal_tiers: current.subtotal_tiers.filter((_, i) => i !== idx) })}
                    className="pb-2 text-sm font-medium text-red-600"
                  >
                    Remove
                  </button>
                </div>
              ))}
              {current.subtotal_tiers.length === 0 && (
                <p className="text-sm text-neutral-500">No subtotal tiers.</p>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Quantity tiers</h3>
              <button
                onClick={() =>
                  update({
                    quantity_tiers: [
                      ...current.quantity_tiers,
                      { min_quantity: 5, kind: "percent", value: 10 },
                    ],
                  })
                }
                className={addBtnCls}
              >
                Add tier
              </button>
            </div>
            <div className="mt-2 space-y-2">
              {current.quantity_tiers.map((t, idx) => (
                <div key={idx} className="grid items-end gap-3 rounded-lg border border-neutral-200 p-3 sm:grid-cols-[1fr_1fr_auto]">
                  <label className={labelCls}>
                    Buy at least (items)
                    <input
                      type="number"
                      min="0"
                      value={t.min_quantity}
                      onChange={(e) => updateQuantityTier(idx, { min_quantity: Number(e.target.value) })}
                      className={inputCls}
                    />
                  </label>
                  <label className={labelCls}>
                    Get
                    {tierValue(t, (patch) => updateQuantityTier(idx, patch))}
                  </label>
                  <button
                    onClick={() => update({ quantity_tiers: current.quantity_tiers.filter((_, i) => i !== idx) })}
                    className="pb-2 text-sm font-medium text-red-600"
                  >
                    Remove
                  </button>
                </div>
              ))}
              {current.quantity_tiers.length === 0 && (
                <p className="text-sm text-neutral-500">No quantity tiers.</p>
              )}
            </div>
            <p className="mt-1 text-xs text-neutral-500">
              When several tiers match, the buyer gets the single best one.
            </p>
          </div>

        </div>
      )}

      <div className="mt-4 border-t border-neutral-100 pt-4">
        <p className="text-sm font-semibold">Free shipping</p>
        <p className="mt-1 text-sm text-neutral-500">
          Its own store policy (launch-test fix #12): it applies whenever it is switched
          on and the threshold is met, whether or not the form-wide sale above is active.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="flex items-start gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={current.free_shipping_enabled}
              onChange={(e) => update({ free_shipping_enabled: e.target.checked })}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              Free shipping threshold
              <span className="mt-0.5 block text-xs font-normal text-neutral-500">
                Shipping drops to $0 when the merchandise total after discounts reaches the
                threshold.
              </span>
            </span>
          </label>
          {current.free_shipping_enabled && (
            <label className={labelCls}>
              Free shipping at (USD)
              <MoneyInput
                cents={current.free_shipping_threshold_cents}
                onChange={(v) => update({ free_shipping_threshold_cents: v })}
                placeholder="50.00"
              />
            </label>
          )}
        </div>
      </div>
    </section>
  );
}

// -------------------------------------------------------------------- theme
function ThemeImageUploadButton({ onFile }: { onFile: (f: File) => void }) {
  return (
    <label className="mt-2 inline-block cursor-pointer rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50">
      Upload image
      <input
        type="file" accept="image/*" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }}
      />
    </label>
  );
}

export function ThemeEditor({
  theme,
  setTheme,
  userId,
  onError,
}: {
  theme: FormTheme;
  setTheme: (t: FormTheme) => void;
  userId?: string;
  onError?: (msg: string) => void;
}) {
  function update(patch: Partial<FormTheme>) {
    setTheme({ ...theme, ...patch });
  }
  // Same upload path as product photos (product-images bucket), filed under
  // the owner's theme/ folder; the bucket policy keys on the uid segment.
  async function uploadThemeImage(file: File, apply: (url: string) => void) {
    if (!userId) return;
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const path = `${userId}/theme/${uid()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { error } = await supabase.storage.from("product-images").upload(path, file);
    if (error) {
      onError?.(`Image upload failed: ${error.message}`);
      return;
    }
    const { data } = supabase.storage.from("product-images").getPublicUrl(path);
    apply(data.publicUrl);
  }
  return (
    <section className={sectionCls}>
      <h2 className="font-semibold">Theme and branding</h2>
      <div className="mt-4">
        <p className={labelCls}>Preset themes</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {THEME_PRESETS.map((preset) => (
            <button
              key={preset.id}
              onClick={() => setTheme({ ...preset.theme })}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
                theme.preset === preset.id
                  ? "border-neutral-900 bg-neutral-900 text-white"
                  : "border-neutral-300 hover:bg-neutral-100"
              }`}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <label className={labelCls}>
          Accent color
          <input type="color" value={theme.primary_color} onChange={(e) => update({ primary_color: e.target.value })} className="mt-1 h-10 w-full rounded-lg border border-neutral-300 bg-white px-1 py-1" />
        </label>
        <label className={labelCls}>
          Font
          <select value={theme.font} onChange={(e) => update({ font: e.target.value })} className={inputCls}>
            <option value="sans">Sans</option>
            <option value="serif">Serif</option>
            <option value="rounded">Rounded</option>
            <option value="mono">Mono</option>
          </select>
        </label>
        <label className={labelCls}>
          Card corners (px)
          <input type="number" min="0" max="32" value={theme.block_radius} onChange={(e) => update({ block_radius: Number(e.target.value) })} className={inputCls} />
        </label>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <label className={labelCls}>
          Page background
          <select
            value={theme.background.kind}
            onChange={(e) => update({ background: { ...theme.background, kind: e.target.value as FormTheme["background"]["kind"] } })}
            className={inputCls}
          >
            <option value="solid">Solid color</option>
            <option value="gradient">Gradient</option>
            <option value="pattern">Dot pattern</option>
            <option value="texture">Texture</option>
            <option value="image">Image (full-bleed)</option>
          </select>
        </label>
        {theme.background.kind === "image" ? (
          <div>
            <span className={labelCls}>Background image URL</span>
            <input
              value={theme.background.value}
              onChange={(e) => update({ background: { ...theme.background, value: e.target.value } })}
              className={inputCls}
              placeholder="https://... (fills the whole page behind the form)"
            />
            {userId && (
              <ThemeImageUploadButton
                onFile={(f) =>
                  void uploadThemeImage(f, (url) =>
                    update({ background: { ...theme.background, value: url } }),
                  )
                }
              />
            )}
          </div>
        ) : (
          <label className={labelCls}>
            Background color
            <input type="color" value={theme.background.value} onChange={(e) => update({ background: { ...theme.background, value: e.target.value } })} className="mt-1 h-10 w-full rounded-lg border border-neutral-300 bg-white px-1 py-1" />
          </label>
        )}
        {theme.background.kind === "gradient" && (
          <label className={labelCls}>
            Gradient end color
            <input type="color" value={theme.background.value2 ?? "#ffffff"} onChange={(e) => update({ background: { ...theme.background, value2: e.target.value } })} className="mt-1 h-10 w-full rounded-lg border border-neutral-300 bg-white px-1 py-1" />
          </label>
        )}
        <label className={labelCls}>
          Block borders
          <select value={theme.block_border_style} onChange={(e) => update({ block_border_style: e.target.value as FormTheme["block_border_style"] })} className={inputCls}>
            <option value="shadow">Soft shadow</option>
            <option value="solid">Solid border</option>
            <option value="dashed">Dashed border</option>
            <option value="none">None</option>
          </select>
        </label>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <span className={labelCls}>Header image URL (top banner)</span>
          <input value={theme.header_image_url ?? ""} onChange={(e) => update({ header_image_url: e.target.value })} className={inputCls} placeholder="https://..." />
          {userId && (
            <ThemeImageUploadButton
              onFile={(f) =>
                void uploadThemeImage(f, (url) => update({ header_image_url: url }))
              }
            />
          )}
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm font-medium">
          <input type="checkbox" checked={theme.powered_by} onChange={(e) => update({ powered_by: e.target.checked })} className="h-4 w-4" />
          Show the &quot;Powered by BoothForm&quot; footer badge
        </label>
      </div>
    </section>
  );
}
