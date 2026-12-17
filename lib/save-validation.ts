import type { Block, FormSale } from "@/lib/types";

/**
 * Save validation for the form builder (P0-2, BACKEND-PARITY.md).
 *
 * EZFormz semantics: there is NO autosave, and a save can be BLOCKED by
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
  /** Group heading, EZFormz style ("Review the name and price of ..."). */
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
  variants?: { name: string; price_cents: number }[];
  pricing_tiers?: { price_cents: number }[];
}

export interface SaveValidationShipping {
  name: string;
  price_cents: number;
}

export interface SaveValidationInput {
  title: string;
  /** The final slug the save would write (slugify(slug || title)). */
  slug: string;
  blocks: Block[];
  products: SaveValidationProduct[];
  shipping: SaveValidationShipping[];
  /** The form-wide sale from settings (P0-5); absent/null = not configured. */
  sale?: FormSale | null;
}

function isNegative(v: number | null | undefined): boolean {
  return typeof v === "number" && Number.isFinite(v) && v < 0;
}

export function validateFormSave(input: SaveValidationInput): SaveIssueGroup[] {
  const groups: SaveIssueGroup[] = [];
  const group = (id: string, heading: string, anchor: string, messages: string[]) => {
    // Dedupe identical messages (e.g. two unnamed shipping choices produce
    // the same sentence; EZFormz shows the alert once per problem kind).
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

  // ---------------------------------------------------------- payment methods
  const paymentMessages: string[] = [];
  for (const block of input.blocks) {
    if (block.type !== "payment_instructions") continue;
    const methods = block.methods ?? [];
    if (methods.length > 0 && methods.some((m) => !m.label?.trim()))
      paymentMessages.push("Add a label for each payment method.");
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
      if (!isNegative(v.price_cents)) continue;
      const vName = v.name?.trim();
      productMessages.push(
        `${who} variant ${vName ? `"${vName}"` : "(unnamed)"} has a negative price. Prices can't be negative.`,
      );
    }
    for (const t of p.pricing_tiers ?? []) {
      if (!isNegative(t.price_cents)) continue;
      productMessages.push(`${who} has a negative bulk tier price. Prices can't be negative.`);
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

  return groups;
}
