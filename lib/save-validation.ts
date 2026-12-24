import type { Block, Coupon, FormSale } from "@/lib/types";
import { isKnownStyleFont } from "@/lib/block-style";
import {
  countdownTimezone,
  isValidCountdownDate,
  isValidCountdownTime,
} from "@/lib/countdown";
import { conditionIssues } from "@/lib/conditions";
import { calculationIssues } from "@/lib/calculations";

/**
 * Save validation for the form builder (P0-2, BACKEND-PARITY.md).
 *
 * the reference product semantics: there is NO autosave, and a save can be BLOCKED by
 * inline validation alerts that name the problem (audit 2026-12-17 §3: an
 * unnamed shipping option blocked the save with "Add a name for this
 * shipping choice." under "Review the name and price of each shipping
 * choice."). Before this module, OrderForm's save silently DROPPED
 * blank-named products/shipping options and clamped negative prices to 0,
 * so a seller could lose rows without ever being told.
 *
 * Pure and structural: it takes the minimal shape it needs so the builder
 * can pass its draft types without a conversion step.
 */

export interface SaveIssueGroup {
  /** Stable id, also used as the report key. */
  id: string;
  /** Group heading, the reference product style ("Review the name and price of ..."). */
  heading: string;
  /** DOM id of the builder section the group points at. */
  anchor: string;
  messages: string[];
}

export interface SaveValidationProduct {
  name: string;
  price_cents: number;
  compare_at_cents?: number | null;
  sale_price_cents?: number | null;
  image_urls?: string[];
  links?: string[];
  variants?: {
    name: string;
    price_cents: number;
    sale_price_cents?: number | null;
    low_stock_alert?: number | null;
    max_per_order?: number | null;
    bulk_tiers?: { min_qty: number; kind: string; value: number }[];
    coas?: { batch?: string; url?: string; vendor?: string }[];
  }[];
  pricing_tiers?: {
    min_qty?: number;
    price_cents?: number;
    kind?: string;
    value?: number;
  }[];
}

export interface SaveValidationShipping {
  name: string;
  price_cents: number;
}

/** The coupon fields save validation reads (P0-6); drafts may predate the v2 columns, so every check tolerates undefined. */
export type SaveValidationCoupon = Pick<
  Coupon,
  | "code"
  | "kind"
  | "value"
  | "product_ids"
  | "buy_qty"
  | "get_qty"
  | "get_percent"
  | "shipping_discount_kind"
  | "shipping_discount_value"
  | "min_subtotal_cents"
  | "min_items"
  | "max_uses"
  | "per_customer_limit"
  | "max_discount_cents"
  | "discount_budget_cents"
>;

export interface SaveValidationInput {
  title: string;
  /** The final slug the save would write (slugify(slug || title)). */
  slug: string;
  blocks: Block[];
  products: SaveValidationProduct[];
  shipping: SaveValidationShipping[];
  /** The form-wide sale from settings (P0-5); absent/null = not configured. */
  sale?: FormSale | null;
  /** Coupons (P0-6); absent = no coupon validation. */
  coupons?: SaveValidationCoupon[];
}

function isNegative(v: number | null | undefined): boolean {
  return typeof v === "number" && Number.isFinite(v) && v < 0;
}

export function validateFormSave(input: SaveValidationInput): SaveIssueGroup[] {
  const groups: SaveIssueGroup[] = [];
  const group = (id: string, heading: string, anchor: string, messages: string[]) => {
    // Dedupe identical messages (e.g. two unnamed shipping choices produce
    // the same sentence; the reference product shows the alert once per problem kind).
    const unique = [...new Set(messages)];
    if (unique.length) groups.push({ id, heading, anchor, messages: unique });
  };

  // ---------------------------------------------------------- form details
  const detailMessages: string[] = [];
  if (!input.title.trim()) detailMessages.push("Give the form a title.");
  if (!input.slug) detailMessages.push("The form needs a valid link slug.");
  group("details", "Review the form details.", "builder-form-details", detailMessages);

  // ---------------------------------------------------------- blocks
  const blockMessages: string[] = [];
  if (!input.blocks.some((b) => b.type === "products"))
    blockMessages.push("Add a Product list block so buyers can order.");
  if (!input.blocks.some((b) => b.type === "customer_info"))
    blockMessages.push("Add a Customer info block so you know who ordered.");
  group("blocks", "Review the form blocks.", "builder-blocks", blockMessages);

  // -------------------------------------------- styles + countdown (P1-9)
  // The renderers clamp/drop anything out of range, so these messages are
  // seller guidance, in the same spirit as the rest of this file: flag the
  // values that would not render the way the seller picked them.
  const styleMessages: string[] = [];
  for (const block of input.blocks) {
    const who = block.label?.trim() || block.heading?.trim() || "A block";
    const s = block.style;
    if (s) {
      if (s.font && !isKnownStyleFont(s.font))
        styleMessages.push(`${who} uses a font that isn't in the style list. Pick one from the Font dropdown.`);
      if (typeof s.font_size === "number" && (s.font_size < 10 || s.font_size > 64))
        styleMessages.push(`${who} has a text size outside 10-64. It will be clamped to that range.`);
      if (typeof s.opacity === "number" && (s.opacity < 0 || s.opacity > 100))
        styleMessages.push(`${who} has an opacity outside 0-100%. It will be clamped to that range.`);
    }
    if (block.type === "countdown") {
      const anyTarget = Boolean(block.target_date || block.target_time || block.target_tz);
      const fullTarget = Boolean(block.target_date && block.target_time && block.target_tz);
      if (anyTarget && !fullTarget)
        styleMessages.push(
          "The countdown timer needs a target date, a target time, and a time zone. Until all three are set it shows the unset message.",
        );
      if (block.target_date && !isValidCountdownDate(block.target_date))
        styleMessages.push("The countdown timer's target date isn't a valid date.");
      if (block.target_time && !isValidCountdownTime(block.target_time))
        styleMessages.push("The countdown timer's target time isn't a valid time.");
      if (block.target_tz && !countdownTimezone(block.target_tz))
        styleMessages.push("The countdown timer's time zone isn't in the list. Pick one from the dropdown.");
    }
  }
  group("styles", "Review the block styles.", "builder-blocks", styleMessages);

  // ------------------------------------------ tranche-2 fields (P1-9)
  // Structural checks for the new field/layout types: configurations
  // that would render as nothing, record nothing, or dead-end the
  // buyer. Calculation problems (deleted/non-numeric sources, wrong
  // source counts, loops) come from the calculation engine itself.
  const fieldMessages: string[] = [];
  const isHttpUrl = (raw: string): boolean => {
    try {
      const u = new URL(raw);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  };
  for (const block of input.blocks) {
    const who = block.label?.trim() || block.heading?.trim() || "A block";
    switch (block.type) {
      case "slider": {
        const min = block.slider_min;
        const max = block.slider_max;
        const step = block.slider_step;
        const start = block.slider_start;
        if (typeof min === "number" && typeof max === "number" && max <= min)
          fieldMessages.push(`${who} is a slider whose maximum is not above its minimum. Raise the maximum.`);
        if (typeof step === "number" && step <= 0)
          fieldMessages.push(`${who} is a slider with a step of ${step}. Steps must be above 0.`);
        if (
          typeof start === "number" &&
          typeof min === "number" &&
          typeof max === "number" &&
          max > min &&
          (start < min || start > max)
        )
          fieldMessages.push(`${who} is a slider whose start value sits outside its min-max range. It will be clamped into range.`);
        break;
      }
      case "multi_select":
        if ((block.options ?? []).filter(Boolean).length === 0)
          fieldMessages.push(`${who} is a Multiple Choice field with no choices. Add at least one choice.`);
        break;
      case "poll":
        if ((block.options ?? []).filter(Boolean).length < 2)
          fieldMessages.push(`${who} is a poll with fewer than two options. Add at least two options for buyers to pick from.`);
        break;
      case "image_choice": {
        const opts = block.image_options ?? [];
        if (opts.length === 0)
          fieldMessages.push(`${who} is an Image Choice field with no options. Add at least one image option.`);
        else if (opts.some((o) => !o.label?.trim()))
          fieldMessages.push(`${who} has an image option with no label. The label is what the order records, so every option needs one.`);
        break;
      }
      case "hidden":
        if (!block.hidden_value?.trim() && !block.url_param?.trim())
          fieldMessages.push(`${who} is a Hidden Field with no value and no URL parameter. It would record nothing; set one or the other.`);
        break;
      case "hyperlink": {
        const url = block.link_url?.trim() ?? "";
        if (!url)
          fieldMessages.push("A hyperlink block has no URL. Paste the link it should open.");
        else if (!isHttpUrl(url))
          fieldMessages.push(`A hyperlink block's URL ("${url}") is not a valid http(s) link.`);
        break;
      }
      case "image":
        if (!block.image_url?.trim())
          fieldMessages.push("An image block has no image yet. Upload one or paste an image URL.");
        break;
      case "agreement": {
        const items = block.agreement_items ?? [];
        if (items.length === 0)
          fieldMessages.push(`${who} is an Agreement block with no items. Add at least one statement for buyers to agree to.`);
        else if (items.some((it) => !it.text?.trim()))
          fieldMessages.push(`${who} has an agreement item with no text. Write the statement or remove the item.`);
        break;
      }
      default:
        break;
    }
  }
  fieldMessages.push(
    ...calculationIssues(input.blocks, (b) => b.label?.trim() || b.heading?.trim() || b.type).map(
      (i) => i.message,
    ),
  );
  group("fields", "Review the field settings.", "builder-blocks", fieldMessages);

  // ---------------------------------------------------------- payment methods
  const paymentMessages: string[] = [];
  for (const block of input.blocks) {
    if (block.type !== "payment_instructions") continue;
    const methods = block.methods ?? [];
    if (methods.length > 0 && methods.some((m) => !m.label?.trim()))
      paymentMessages.push("Add a label for each payment method.");
    // P0-7: limits & payment adjustment + QR link sanity. A method is
    // named by its label when it has one, else the generic phrasing.
    for (const m of methods) {
      const label = m.label?.trim();
      const who = label ? `"${label}"` : "A payment method";
      if (isNegative(m.transaction_limit_cents))
        paymentMessages.push(
          `${who} has a negative transaction limit. Amounts can't be negative.`,
        );
      const adjKind = m.adjustment_kind ?? "none";
      const adjValue = m.adjustment_value;
      if (adjKind !== "none") {
        if (isNegative(adjValue))
          paymentMessages.push(
            `${who} has a negative payment adjustment. Amounts can't be negative.`,
          );
        if (
          (adjKind === "surcharge_percent" || adjKind === "discount_percent") &&
          typeof adjValue === "number" &&
          adjValue > 100
        )
          paymentMessages.push(
            `${who} adjusts by more than 100%. Percent adjustments can't pass 100.`,
          );
      }
      const qr = m.qr_url?.trim();
      if (qr) {
        let ok = false;
        try {
          const u = new URL(qr);
          ok = u.protocol === "http:" || u.protocol === "https:";
        } catch {
          ok = false;
        }
        if (!ok)
          paymentMessages.push(
            `${who} has a QR image link that isn't a valid URL. Paste a full http(s) link or upload the image.`,
          );
      }
    }
  }
  group("payments", "Review the payment methods.", "builder-blocks", paymentMessages);

  // ---------------------------------------------------------- products
  const productMessages: string[] = [];
  for (const p of input.products) {
    const name = p.name?.trim() ?? "";
    if (!name) productMessages.push("Add a name for this product.");
    const who = name ? `"${name}"` : "A product";
    if (isNegative(p.price_cents))
      productMessages.push(
        name
          ? `"${name}" has a negative price. Prices can't be negative.`
          : "A product has a negative price. Prices can't be negative.",
      );
    if (isNegative(p.sale_price_cents))
      productMessages.push(`${who} has a negative sale price. Prices can't be negative.`);
    if (isNegative(p.compare_at_cents))
      productMessages.push(`${who} has a negative compare-at price. Prices can't be negative.`);
    for (const v of p.variants ?? []) {
      const vName = v.name?.trim();
      const vWho = `${who} variant ${vName ? `"${vName}"` : "(unnamed)"}`;
      if (isNegative(v.price_cents))
        productMessages.push(`${vWho} has a negative price. Prices can't be negative.`);
      // Variant completeness (P1-10): the SALE / BULK panels and the
      // row's alert / cap fields get the same no-negative treatment,
      // plus the percent ceiling on bulk tiers.
      if (isNegative(v.sale_price_cents))
        productMessages.push(`${vWho} has a negative sale price. Prices can't be negative.`);
      if (isNegative(v.low_stock_alert))
        productMessages.push(`${vWho} has a negative low-stock alert. Counts can't be negative.`);
      if (isNegative(v.max_per_order))
        productMessages.push(`${vWho} has a negative max per order. Counts can't be negative.`);
      for (const t of v.bulk_tiers ?? []) {
        if (isNegative(t.value))
          productMessages.push(`${vWho} has a bulk tier with a negative discount.`);
        if (t.kind === "percent" && t.value > 100)
          productMessages.push(`${vWho} has a bulk tier over 100% off.`);
        if (!(t.min_qty >= 1))
          productMessages.push(`${vWho} has a bulk tier that starts below 1 item.`);
      }
      for (const c of v.coas ?? []) {
        if (c.url?.trim() && !/^https?:\/\//i.test(c.url.trim()))
          productMessages.push(
            `${vWho} has a COA link that isn't a valid URL. Paste a full http(s) link.`,
          );
      }
    }
    // Product completeness (P1-10): Photos and Links cap at 8 (audit §4).
    if ((p.image_urls ?? []).length > 8)
      productMessages.push(`${who} has more than 8 photos. Remove some photos.`);
    if ((p.links ?? []).length > 8)
      productMessages.push(`${who} has more than 8 links. Remove some links.`);
    for (const link of p.links ?? []) {
      if (!/^https?:\/\//i.test(link.trim()))
        productMessages.push(`${who} has a link that isn't a valid URL. Paste a full http(s) link.`);
    }
    for (const t of p.pricing_tiers ?? []) {
      // Product bulk tiers (#33): a tier with no kind is the legacy
      // fixed unit price and keeps the original check; the discount
      // kinds validate like the per-variant tiers above.
      const kind = t.kind ?? "fixed_price";
      if (kind === "fixed_price") {
        if (isNegative(t.price_cents))
          productMessages.push(`${who} has a negative bulk tier price. Prices can't be negative.`);
        continue;
      }
      if (isNegative(t.value))
        productMessages.push(`${who} has a bulk tier with a negative discount.`);
      if (kind === "percent" && (t.value ?? 0) > 100)
        productMessages.push(`${who} has a bulk tier over 100% off.`);
      if (!((t.min_qty ?? 0) >= 1))
        productMessages.push(`${who} has a bulk tier that starts below 1 item.`);
    }
  }
  group("products", "Review the name and price of each product.", "builder-products", productMessages);

  // ---------------------------------------------------------- shipping
  const shippingMessages: string[] = [];
  for (const s of input.shipping) {
    const name = s.name?.trim() ?? "";
    if (!name) shippingMessages.push("Add a name for this shipping choice.");
    if (isNegative(s.price_cents))
      shippingMessages.push(
        name
          ? `"${name}" has a negative price. Prices can't be negative.`
          : "A shipping choice has a negative price. Prices can't be negative.",
      );
  }
  group(
    "shipping",
    "Review the name and price of each shipping choice.",
    "builder-shipping",
    shippingMessages,
  );

  // ---------------------------------------------------------- form-wide sale
  const saleMessages: string[] = [];
  const sale = input.sale;
  if (sale) {
    const checkTier = (kind: "percent" | "fixed", value: number) => {
      if (isNegative(value))
        saleMessages.push("A sale tier has a negative discount. Amounts can't be negative.");
      if (kind === "percent" && typeof value === "number" && value > 100)
        saleMessages.push("A sale tier takes more than 100% off. Percent off can't pass 100.");
    };
    for (const t of sale.subtotal_tiers ?? []) {
      if (isNegative(t.threshold_cents))
        saleMessages.push("A sale tier has a negative spend threshold. Amounts can't be negative.");
      checkTier(t.kind, t.value);
    }
    for (const t of sale.quantity_tiers ?? []) {
      if (isNegative(t.min_quantity))
        saleMessages.push("A sale tier has a negative item count. Counts can't be negative.");
      checkTier(t.kind, t.value);
    }
    if (isNegative(sale.free_shipping_threshold_cents))
      saleMessages.push("The free-shipping threshold is negative. Amounts can't be negative.");
    if (sale.starts_at && sale.ends_at && new Date(sale.ends_at) <= new Date(sale.starts_at))
      saleMessages.push("The sale ends before it starts. Check the sale dates.");
  }
  group("sale", "Review the form-wide sale.", "builder-sales", saleMessages);

  // ---------------------------------------------------------- coupons
  const couponMessages: string[] = [];
  const seenCodes = new Map<string, number>();
  for (const c of input.coupons ?? []) {
    const code = c.code?.trim().toUpperCase() ?? "";
    if (!code) continue; // blank-code rows are dropped at save, as before
    seenCodes.set(code, (seenCodes.get(code) ?? 0) + 1);
    const who = `Coupon "${code}"`;
    const percentKind =
      c.kind === "percent" ||
      c.kind === "percent_products" ||
      c.kind === "percent_highest";
    if (isNegative(c.value))
      couponMessages.push(`${who} has a negative discount. Amounts can't be negative.`);
    if (percentKind && typeof c.value === "number" && c.value > 100)
      couponMessages.push(`${who} takes more than 100% off. Percent off can't pass 100.`);
    if (
      percentKind &&
      c.value === 0 &&
      (c.shipping_discount_kind ?? "none") === "none"
    )
      couponMessages.push(`${who} takes 0% off. Give it a percent or a shipping discount.`);
    if (c.kind === "buy_x_get_y") {
      if (!(c.buy_qty && c.buy_qty >= 1) || !(c.get_qty && c.get_qty >= 1))
        couponMessages.push(`${who} needs a Buy quantity and a Get quantity of at least 1.`);
      if (
        typeof c.get_percent === "number" &&
        (c.get_percent < 1 || c.get_percent > 100)
      )
        couponMessages.push(`${who} has a Get percent outside 1-100.`);
    }
    const scoped =
      c.kind === "percent_products" ||
      c.kind === "fixed_products" ||
      c.kind === "buy_x_get_y";
    if (scoped && (c.product_ids ?? []).length === 0)
      couponMessages.push(`${who} applies to selected products, but none are selected.`);
    if (isNegative(c.shipping_discount_value))
      couponMessages.push(`${who} has a negative shipping discount. Amounts can't be negative.`);
    if (
      c.shipping_discount_kind === "percent" &&
      typeof c.shipping_discount_value === "number" &&
      c.shipping_discount_value > 100
    )
      couponMessages.push(`${who} takes more than 100% off shipping. Percent off can't pass 100.`);
    const limitFields: [number | null | undefined, string][] = [
      [c.min_subtotal_cents, "minimum purchase"],
      [c.max_discount_cents, "max discount per order"],
      [c.discount_budget_cents, "discount budget"],
    ];
    for (const [v, label] of limitFields) {
      if (isNegative(v))
        couponMessages.push(`${who} has a negative ${label}. Amounts can't be negative.`);
    }
    const countFields: [number | null | undefined, string][] = [
      [c.min_items, "minimum items"],
      [c.max_uses, "max uses"],
      [c.per_customer_limit, "per-customer limit"],
    ];
    for (const [v, label] of countFields) {
      if (isNegative(v))
        couponMessages.push(`${who} has a negative ${label}. Counts can't be negative.`);
      if (typeof v === "number" && v === 0)
        couponMessages.push(`${who} has a ${label} of 0, which blocks every order. Clear it or raise it.`);
    }
  }
  for (const [code, n] of seenCodes) {
    if (n > 1)
      couponMessages.push(
        `${n} coupons use the code "${code}". Codes must be unique on a form.`,
      );
  }
  group("coupons", "Review the coupons.", "builder-coupons", couponMessages);

  // ---------------------------------------------------------- conditional logic
  // P0-8: conditions that can never work as configured (deleted source,
  // self-reference, reference loop, wrong operator, missing compare
  // value, stale choice) block the save; the engine itself degrades
  // them to "not met" if a form like that ever reaches a buyer.
  const condMessages = conditionIssues(
    input.blocks,
    (b) => b.label?.trim() || b.heading?.trim() || b.type,
  ).map((i) => i.message);
  group("conditions", "Review the conditional logic.", "builder-blocks", condMessages);

  return groups;
}
