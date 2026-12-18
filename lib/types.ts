// Shared domain types for OrderForm (EZFormz-parity feature set, original design).

// ------------------------------------------------------------------ blocks
export type SingletonBlockType =
  | "form_header"
  | "products"
  | "moq_progress"
  | "customer_info"
  | "address"
  | "payment_instructions"
  | "payment_proof"
  | "coupon";

export type FieldBlockType =
  | "short_text"
  | "long_text"
  | "dropdown"
  | "checkboxes"
  | "radio"
  | "number"
  | "email"
  | "phone"
  // P1-9 tranche 1: price = "Currency Amount" reference field (never part
  // of order math), rating = 5-star pick, file_upload = buyer file stored
  // in the private proofs bucket (see lib/file-upload.ts).
  | "price"
  | "rating"
  | "file_upload";

/** Non-singleton content blocks: consent checkboxes and read-only panels. */
export type ContentBlockType = "confirmation" | "text_panel" | "countdown";

export type BlockType = SingletonBlockType | FieldBlockType | ContentBlockType;

/** The EZFormz method-type list (audit §5). "custom" = anything else. */
export type PaymentMethodType =
  | "venmo"
  | "cash"
  | "cash_app"
  | "paypal"
  | "zelle"
  | "wise"
  | "zeno"
  | "crypto"
  | "custom";

export const PAYMENT_METHOD_TYPES: { value: PaymentMethodType; label: string }[] = [
  { value: "venmo", label: "Venmo" },
  { value: "cash", label: "Cash" },
  { value: "cash_app", label: "Cash App" },
  { value: "paypal", label: "PayPal" },
  { value: "zelle", label: "Zelle" },
  { value: "wise", label: "Wise" },
  { value: "zeno", label: "Zeno" },
  { value: "crypto", label: "Crypto" },
  { value: "custom", label: "Custom" },
];

/**
 * The per-method Logo dropdown (audit §5): "auto" = Auto-match (resolve
 * from the method type / label / network), "none" = No logo, anything
 * else pins that brand's mark.
 */
export type PaymentLogoChoice =
  | "auto"
  | "none"
  | "cash"
  | "crypto"
  | "usdc"
  | "usdt"
  | "pyusd"
  | "paypal"
  | "solana"
  | "ethereum"
  | "bitcoin"
  | "apple_pay"
  | "venmo"
  | "cash_app"
  | "zelle"
  | "wise";

/** A concrete logo, after Auto-match resolution ("auto"/"none" removed). */
export type PaymentLogo = Exclude<PaymentLogoChoice, "auto" | "none">;

export const PAYMENT_LOGO_OPTIONS: { value: PaymentLogoChoice; label: string }[] = [
  { value: "auto", label: "Auto-match" },
  { value: "none", label: "No logo" },
  { value: "cash", label: "Cash ($)" },
  { value: "crypto", label: "Generic crypto" },
  { value: "usdc", label: "USDC" },
  { value: "usdt", label: "USDT" },
  { value: "pyusd", label: "PYUSD" },
  { value: "paypal", label: "PayPal" },
  { value: "solana", label: "Solana" },
  { value: "ethereum", label: "Ethereum" },
  { value: "bitcoin", label: "Bitcoin" },
  { value: "apple_pay", label: "Apple Pay" },
  { value: "venmo", label: "Venmo" },
  { value: "cash_app", label: "Cash App" },
  { value: "zelle", label: "Zelle" },
  { value: "wise", label: "Wise" },
];

/** Chip glyph + accessible name for each concrete logo (no brand assets ship). */
export const PAYMENT_LOGO_MARKS: Record<PaymentLogo, { glyph: string; name: string }> = {
  cash: { glyph: "$", name: "Cash" },
  crypto: { glyph: "◆", name: "Crypto" },
  usdc: { glyph: "$", name: "USDC" },
  usdt: { glyph: "₮", name: "USDT" },
  pyusd: { glyph: "P$", name: "PYUSD" },
  paypal: { glyph: "P", name: "PayPal" },
  solana: { glyph: "◎", name: "Solana" },
  ethereum: { glyph: "Ξ", name: "Ethereum" },
  bitcoin: { glyph: "₿", name: "Bitcoin" },
  apple_pay: { glyph: "", name: "Apple Pay" },
  venmo: { glyph: "V", name: "Venmo" },
  cash_app: { glyph: "$", name: "Cash App" },
  zelle: { glyph: "Z", name: "Zelle" },
  wise: { glyph: "W", name: "Wise" },
};

/**
 * "Limits & payment adjustment" (audit §5): the adjustment is figured by
 * the pricing engine on the order total and recorded on the order.
 * adjustment_value is a percent (0-100) for the *_percent kinds and cents
 * for the *_fixed kinds.
 */
export type PaymentAdjustmentKind =
  | "none"
  | "surcharge_percent"
  | "surcharge_fixed"
  | "discount_percent"
  | "discount_fixed";

export const PAYMENT_ADJUSTMENT_OPTIONS: { value: PaymentAdjustmentKind; label: string }[] = [
  { value: "none", label: "None" },
  { value: "surcharge_percent", label: "Surcharge (%)" },
  { value: "surcharge_fixed", label: "Surcharge ($)" },
  { value: "discount_percent", label: "Discount (%)" },
  { value: "discount_fixed", label: "Discount ($)" },
];

/** One structured payment method a seller offers (Cash App, USDC ETH, ...). */
export interface PaymentMethod {
  id: string;
  label: string; // "Cash App", "Bitcoin"
  network?: string; // "Ethereum", "TRON" (optional)
  address: string; // the address / handle buyers pay to
  instructions?: string; // seller notes shown in the panel
  verification_label?: string; // e.g. "Transaction hash / TXID"
  verification_help?: string; // helper text under the verification field
  /**
   * How the buyer confirms payment for this method: "hash" = a transaction
   * hash / TXID is the required proof (crypto style); "screenshot" = a
   * payment-proof screenshot upload is required instead and the verification
   * field becomes optional (Cash App / Venmo style). Unset = smart default
   * from methodConfirmation().
   */
  confirmation?: "hash" | "screenshot";
  /** Method type (P0-7); unset = inferred from the label where needed. */
  type?: PaymentMethodType;
  /** Logo dropdown choice (P0-7); unset = "auto". */
  logo?: PaymentLogoChoice;
  /** Short buyer-facing note, e.g. "Use Friends & Family" (P0-7). */
  note?: string;
  /** QR code image URL: an uploaded image or an image-from-URL (P0-7). */
  qr_url?: string;
  /** Transaction limit in cents (P0-7); 0 / null / unset = unlimited. */
  transaction_limit_cents?: number | null;
  /** Payment adjustment kind (P0-7); unset = "none". */
  adjustment_kind?: PaymentAdjustmentKind;
  /** Percent (0-100) or cents, per adjustment_kind (P0-7). */
  adjustment_value?: number;
  /** Published toggle (P0-7); absent = published (pre-P0-7 methods). */
  published?: boolean;
}

/** True when the method is offered at checkout (absent flag = published). */
export function paymentMethodPublished(m: PaymentMethod): boolean {
  return m.published !== false;
}

const LOGO_BY_TYPE: Partial<Record<PaymentMethodType, PaymentLogo>> = {
  venmo: "venmo",
  cash: "cash",
  cash_app: "cash_app",
  paypal: "paypal",
  zelle: "zelle",
  wise: "wise",
  crypto: "crypto",
};

const LOGO_BY_TEXT: [RegExp, PaymentLogo][] = [
  [/\busdc\b/i, "usdc"],
  [/\busdt\b|tether/i, "usdt"],
  [/\bpyusd\b/i, "pyusd"],
  [/\bsolana\b|\bsol\b/i, "solana"],
  [/\bethereum\b|\beth\b/i, "ethereum"],
  [/\bbitcoin\b|\bbtc\b/i, "bitcoin"],
  [/apple\s?pay/i, "apple_pay"],
  [/cash\s?app/i, "cash_app"],
  [/venmo/i, "venmo"],
  [/zelle/i, "zelle"],
  [/paypal/i, "paypal"],
  [/\bwise\b/i, "wise"],
  [/\bcash\b/i, "cash"],
];

/**
 * The concrete logo a method shows, or null for No logo. An explicit
 * dropdown choice wins; "auto" resolves from label/network text first
 * (so "USDC (Ethereum)" gets the USDC mark), then the method type.
 */
export function paymentLogoFor(m: PaymentMethod): PaymentLogo | null {
  const choice = m.logo ?? "auto";
  if (choice === "none") return null;
  if (choice !== "auto") return choice;
  const text = `${m.label ?? ""} ${m.network ?? ""}`;
  for (const [re, logo] of LOGO_BY_TEXT) if (re.test(text)) return logo;
  return (m.type && LOGO_BY_TYPE[m.type]) || null;
}

// ------------------------------------------------------- saved payments
/**
 * Saved payments identity (P0-7): two methods are "the same" saved
 * payment when label and address match. Used to dedupe the account list
 * and to hide already-imported methods in the builder's picker.
 */
export function paymentMethodKey(m: PaymentMethod): string {
  return `${(m.label ?? "").trim().toLowerCase()}|${(m.address ?? "").trim().toLowerCase()}`;
}

export function isSavedPaymentDuplicate(
  list: PaymentMethod[],
  m: PaymentMethod,
): boolean {
  const key = paymentMethodKey(m);
  return list.some((s) => paymentMethodKey(s) === key);
}

/** A fresh copy of a saved payment for a form: same fields, new id. */
export function copyPaymentMethodForForm(m: PaymentMethod): PaymentMethod {
  return { ...m, id: uid() };
}

const CRYPTO_METHOD_LABEL =
  /\b(usdc|usdt|btc|bitcoin|eth|ethereum|sol|solana|ltc|litecoin|xrp|doge|bnb|trx|tron|crypto)\b/i;
const SCREENSHOT_METHOD_LABEL = /\b(cash\s?app|venmo|zelle|paypal|apple\s?pay|cash)\b/i;

/**
 * The confirmation a method requires, resolving the seller's explicit choice
 * first and falling back to a smart default: a method with a network, or a
 * crypto-sounding label, confirms by transaction hash; Cash App / Venmo /
 * Zelle / PayPal style labels (and anything unrecognized) confirm by
 * screenshot upload. Use this everywhere instead of reading
 * method.confirmation directly.
 */
export function methodConfirmation(m: PaymentMethod): "hash" | "screenshot" {
  if (m.confirmation === "hash" || m.confirmation === "screenshot")
    return m.confirmation;
  if (m.network?.trim()) return "hash";
  const label = m.label ?? "";
  if (CRYPTO_METHOD_LABEL.test(label)) return "hash";
  if (SCREENSHOT_METHOD_LABEL.test(label)) return "screenshot";
  return "screenshot";
}

// ------------------------------------------------------- conditional logic
/**
 * Conditional logic (P0-8, BACKEND-PARITY.md item 8; audit §3): a block
 * may carry "Show when ALL/ANY of these are true" conditions on OTHER
 * blocks' answers. The operator vocabulary is fixed here; which
 * operators fit which source field type, and how they evaluate, live in
 * lib/conditions.ts (the one shared engine: builder, both renderers,
 * preview, and the submit route all use it).
 */
export type ConditionOperator =
  // text sources
  | "equals"
  | "not_equals"
  | "contains"
  | "starts_with"
  | "ends_with"
  // single-choice sources
  | "is"
  | "is_not"
  // multi-choice sources
  | "includes_any"
  // number sources (equals / not_equals above are shared)
  | "greater_than"
  | "less_than"
  | "greater_or_equal"
  | "less_or_equal"
  // any value-bearing source
  | "is_empty"
  | "is_not_empty"
  // confirmation (toggle) sources
  | "is_checked"
  | "is_not_checked";

/** One condition: the source block's answer, an operator, a compare value. */
export interface BlockCondition {
  source_id: string; // id of another block on the same form
  operator: ConditionOperator;
  /** Comparison value; absent for value-less operators (is_empty, is_checked, ...). */
  value?: string;
}

export interface BlockConditions {
  combine: "all" | "any"; // "Show when ALL/ANY of these are true"
  conditions: BlockCondition[];
}

/**
 * The shared STYLE panel (P1-9 tranche 1; audit §3). One optional style
 * object on any text-bearing block; absent fields mean "inherit the form
 * theme", so an unstyled block renders exactly as it did before styles
 * existed. `font` is a font NAME from STYLE_FONT_GROUPS (lib/block-style
 * .ts); the CSS stack for a name lives there too, next to the next/font
 * variables that serve it. Ranges follow the audit: text size 10-64,
 * opacity 0-100 (a percent). Renderers convert through blockStyleCss(),
 * which clamps and drops anything it does not recognize, so a hand-edited
 * or stale style object can never break a public page.
 */
export interface BlockStyle {
  font?: string;
  font_size?: number; // px, 10-64
  bold?: boolean; // Weight: Default (absent/false) / Bold (true)
  align?: "left" | "center" | "right";
  letter_spacing?: number; // px
  line_height?: number; // unitless multiplier
  color?: string; // font color, #rrggbb
  background?: string; // #rrggbb
  decoration?: "none" | "underline" | "strikethrough" | "italic";
  opacity?: number; // percent, 0-100
}

export interface Block {
  id: string;
  type: BlockType;
  /** Conditional visibility (P0-8); absent/null/empty = always shown. */
  conditions?: BlockConditions | null;
  /** Shared STYLE panel (P1-9); absent/null = theme defaults. */
  style?: BlockStyle | null;
  // field blocks
  label?: string;
  required?: boolean;
  options?: string[];
  placeholder?: string;
  help_text?: string;
  // price field (P1-9): seller-set preset the buyer sees prefilled and can
  // change. A display string like "25.00"; the buyer's final value rides
  // in answers like any field and NEVER enters pricing (lib/pricing.ts
  // does not read answers at all).
  default_value?: string;
  // countdown block (P1-9): wall-clock target in a named zone. target_date
  // is "YYYY-MM-DD", target_time is "HH:MM" (24h), target_tz is a value
  // from COUNTDOWN_TIMEZONES (lib/countdown.ts). All three must be set for
  // the timer to run; otherwise the block shows the unset text.
  target_date?: string;
  target_time?: string;
  target_tz?: string;
  // form_header
  heading?: string;
  subheading?: string;
  image_url?: string;
  // payment_instructions
  text?: string;
  methods?: PaymentMethod[]; // structured payment methods (item 1)
  // payment_proof
  instructions?: string;
  // customer_info
  username_label?: string; // label for the required username field
  // confirmation: label = short label (errors + dashboard), text = full text
  // text_panel: heading + text
}

export const SINGLETON_BLOCKS: SingletonBlockType[] = [
  "form_header",
  "products",
  "moq_progress",
  "customer_info",
  "address",
  "payment_instructions",
  "payment_proof",
  "coupon",
];

export const FIELD_BLOCK_TYPES: FieldBlockType[] = [
  "short_text",
  "long_text",
  "dropdown",
  "checkboxes",
  "radio",
  "number",
  "email",
  "phone",
  "price",
  "rating",
  "file_upload",
];

export const CONTENT_BLOCK_TYPES: ContentBlockType[] = ["confirmation", "text_panel", "countdown"];

export const DEFAULT_USERNAME_LABEL = "Username (Telegram / Discord / WhatsApp)";

// ------------------------------------------------------------------- theme
export interface FormTheme {
  preset: string;
  primary_color: string;
  font: string; // 'sans' | 'serif' | 'rounded' | 'mono' | 'manifest'
  background: { kind: "solid" | "gradient" | "pattern" | "texture" | "image"; value: string; value2?: string };
  block_border_style: "solid" | "dashed" | "none" | "shadow";
  block_radius: number; // px
  header_image_url?: string;
  powered_by: boolean;
  /**
   * Signature design-system flag. When set (e.g. "manifest"), public pages
   * switch on that system's component treatments (stamps, load bars, hard
   * shadows) on top of the plain color/font theme. Absent = no treatments.
   */
  signature?: string;
}

export const DEFAULT_THEME: FormTheme = {
  preset: "clean",
  primary_color: "#0e7a4f",
  font: "sans",
  background: { kind: "solid", value: "#f6f7f5" },
  block_border_style: "shadow",
  block_radius: 16,
  powered_by: true,
};

export type FormMode = "group_buy" | "storefront";
export type StoreLayout = "stacked" | "grid";

// ------------------------------------------------------------- form-wide sale
/**
 * How the form-wide sale combines with product/variant promos (product
 * sale prices, bulk tiers, and Promotions) when both match, EZFormz Sales
 * tab wording: "Keep only the better discount" / "Stack" / "Replace".
 */
export type SalePromoInteraction = "better" | "stack" | "replace";

export interface SaleTierBase {
  kind: "percent" | "fixed"; // percent off (1-100) or a fixed amount off (cents)
  value: number;
}

/** "Spend at least $X, get Y off" (EZFormz: Subtotal tiers). */
export interface SaleSubtotalTier extends SaleTierBase {
  threshold_cents: number;
}

/** "Buy at least N items, get Y off" (EZFormz: Quantity tiers). */
export interface SaleQuantityTier extends SaleTierBase {
  min_quantity: number;
}

/**
 * The form-wide sale (P0-5, EZFormz Sales tab). Lives in FormSettings JSON:
 * a form has exactly one sale config, and settings already save wholesale
 * through the builder, so no table is needed. All money is cents; the
 * starts/ends window compares as instants, the same pattern product sale
 * windows (sale_ends_at) already use.
 */
export interface FormSale {
  active: boolean;
  name: string; // e.g. "July 4th Sale" (shown to buyers)
  starts_at: string | null; // ISO instant; null = no start bound
  ends_at: string | null; // ISO instant; null = no end bound
  promo_interaction: SalePromoInteraction;
  allow_coupons: boolean; // "Allow coupons and advanced offers while this sale applies"
  subtotal_tiers: SaleSubtotalTier[];
  quantity_tiers: SaleQuantityTier[];
  free_shipping_enabled: boolean;
  free_shipping_threshold_cents: number | null; // shipping is $0 at/above this merchandise total
}

export const DEFAULT_FORM_SALE: FormSale = {
  active: false,
  name: "",
  starts_at: null,
  ends_at: null,
  promo_interaction: "better",
  allow_coupons: true,
  subtotal_tiers: [],
  quantity_tiers: [],
  free_shipping_enabled: false,
  free_shipping_threshold_cents: null,
};

/** True when the sale toggle is on and `now` is inside its window. */
export function saleIsLive(sale: FormSale | null | undefined, now = new Date()): boolean {
  if (!sale || !sale.active) return false;
  if (sale.starts_at && new Date(sale.starts_at) > now) return false;
  if (sale.ends_at && new Date(sale.ends_at) < now) return false;
  return true;
}

export interface FormSettings {
  moq: number; // minimum total item quantity, 0 = none (ignored in storefront mode)
  currency: string;
  seller_email_notify: boolean;
  success_message?: string;
  mode?: FormMode; // absent = "group_buy" (the original behavior)
  store_layout?: StoreLayout; // storefront catalog layout; absent = "stacked"
  cover_step?: boolean; // true = public form opens on a cover screen (Step 1 of 2)
  sale?: FormSale; // form-wide sale (P0-5); absent = no sale configured
  allow_multiple_coupons?: boolean; // buyers may stack up to 5 codes (P0-6); absent/false = a new code replaces the current one
  request_payment_later?: boolean; // "Let buyers place orders now and request payment later." (P0-7); absent/false = payment confirmation is due at checkout per each method's rules
}

export const DEFAULT_SETTINGS: FormSettings = {
  moq: 0,
  currency: "USD",
  seller_email_notify: true,
  mode: "group_buy",
};

/** The form's mode; anything unset or unknown is a group buy. */
export function formMode(form: { settings?: FormSettings | null }): FormMode {
  return form.settings?.mode === "storefront" ? "storefront" : "group_buy";
}

/** The storefront catalog layout; anything unset or unknown is "stacked". */
export function storeLayout(form: { settings?: FormSettings | null }): StoreLayout {
  return form.settings?.store_layout === "grid" ? "grid" : "stacked";
}

// -------------------------------------------------------------------- form
export type FormStatus = "draft" | "published";

export interface EzForm {
  id: string;
  owner_id: string;
  slug: string;
  title: string;
  description: string | null;
  status: FormStatus;
  blocks: Block[];
  theme: FormTheme;
  settings: FormSettings;
  created_at: string;
  updated_at: string;
  role?: "owner" | "collaborator"; // attached by list endpoints
}

// ---------------------------------------------------------------- products
export interface ProductVariant {
  id: string;
  name: string;
  price_cents: number;
  stock_quantity?: number | null; // null/absent = untracked (always available)
}

/** True when a variant tracks stock and has none left. */
export function variantOutOfStock(v: ProductVariant): boolean {
  return v.stock_quantity != null && v.stock_quantity <= 0;
}

/** Buyer-facing stock suffix for a variant option: " (5 left)" or " (Out of Stock)"; "" when untracked. */
export function variantStockSuffix(v: ProductVariant): string {
  if (v.stock_quantity == null) return "";
  return v.stock_quantity > 0 ? ` (${v.stock_quantity} left)` : " (Out of Stock)";
}

export interface PricingTier {
  min_qty: number;
  price_cents: number;
}

export interface Product {
  id: string;
  form_id: string;
  name: string;
  description: string | null;
  image_url: string | null; // cover image (kept in sync with image_urls[0])
  image_urls: string[]; // all gallery images; first entry is the cover
  label: string | null;
  category: string | null; // storefront shelf/category name, null = uncategorized
  price_cents: number;
  compare_at_cents: number | null;
  sale_price_cents: number | null;
  sale_ends_at: string | null;
  variants: ProductVariant[];
  pricing_tiers: PricingTier[];
  stock_quantity: number | null; // null = unlimited
  sort_order: number;
  is_active: boolean;
}

/** Every image for a product: the gallery list, falling back to the cover. */
export function productImages(p: Product): string[] {
  const list = (p.image_urls ?? []).filter((u) => typeof u === "string" && u.trim());
  if (list.length) return list;
  return p.image_url ? [p.image_url] : [];
}

/** The unit price a buyer pays right now, before tiers/variants. */
export function effectiveBasePrice(p: Product, now = new Date()): number {
  if (
    p.sale_price_cents != null &&
    (p.sale_ends_at == null || new Date(p.sale_ends_at) > now)
  ) {
    return p.sale_price_cents;
  }
  return p.price_cents;
}

/**
 * The undiscounted unit price: variant price, or the product's list price.
 * No product sale price, no bulk tiers. The pricing engine uses this as the
 * base when the form-wide sale replaces (or out-bids) the catalog promos.
 */
export function listUnitPriceFor(p: Product, variantId: string | null): number {
  const variant = p.variants.find((v) => v.id === variantId) ?? null;
  return variant ? variant.price_cents : p.price_cents;
}

/** Unit price for a line: variant or sale/base price, then best bulk tier. */
export function unitPriceFor(
  p: Product,
  variantId: string | null,
  quantity: number,
  now = new Date(),
): number {
  const variant = p.variants.find((v) => v.id === variantId) ?? null;
  let price = variant ? variant.price_cents : effectiveBasePrice(p, now);
  const tiers = [...(p.pricing_tiers ?? [])].sort((a, b) => b.min_qty - a.min_qty);
  for (const tier of tiers) {
    if (quantity >= tier.min_qty) {
      price = Math.min(price, tier.price_cents);
      break;
    }
  }
  return price;
}

// ------------------------------------------------------- shipping / coupons
export interface ShippingOption {
  id: string;
  form_id: string;
  name: string;
  description: string | null;
  price_cents: number;
  sort_order: number;
  is_active: boolean;
}

/**
 * Coupon kinds (P0-6, EZFormz's 11 templates collapse into these engines):
 * the discount target differs per kind; every kind may ALSO carry a
 * shipping discount (EZFormz puts "Shipping discount None/%/Fixed/Free"
 * on every coupon), and Buy X Get Y / Spend X / Buy more / Gift / Bundle
 * templates are presets over these kinds plus the min fields below.
 */
export type CouponKind =
  | "percent" // percent off the entire order
  | "fixed" // fixed amount off the entire order
  | "percent_products" // percent off selected products only
  | "fixed_products" // fixed amount off EACH selected item
  | "percent_highest" // percent off the highest-priced item (one unit)
  | "buy_x_get_y"; // buy X of a selected product, get Y at get_percent off

export type CouponShippingDiscountKind = "none" | "percent" | "fixed" | "free";

export interface Coupon {
  id: string;
  form_id: string;
  code: string;
  name: string | null; // seller-facing label ("Audit 10"); never shown to buyers
  campaign_name: string | null; // seller grouping label (list/search only)
  kind: CouponKind;
  value: number; // percent 1-100 or fixed cents (per selected item for fixed_products)
  product_ids: string[]; // scope for percent_products / fixed_products / buy_x_get_y
  buy_qty: number | null; // buy_x_get_y: units the buyer must buy
  get_qty: number | null; // buy_x_get_y: units discounted per set
  get_percent: number | null; // buy_x_get_y: percent off the "get" units (100 = free)
  shipping_discount_kind: CouponShippingDiscountKind;
  shipping_discount_value: number; // percent 1-100 or fixed cents; ignored for none/free
  min_subtotal_cents: number | null; // checked against the eligible base (scoped kinds: eligible items only)
  min_items: number | null; // eligible item count (scoped kinds: eligible items only)
  max_uses: number | null; // total redemptions across all buyers
  uses: number;
  per_customer_limit: number | null; // redemptions per buyer contact
  first_order_only: boolean;
  max_discount_cents: number | null; // per-order cap on this coupon's total discount
  discount_budget_cents: number | null; // lifetime cap on discount given by this coupon
  budget_used_cents: number;
  stacking_mode: "stackable" | "exclusive"; // exclusive = cannot combine with other codes
  expires_at: string | null;
  is_active: boolean;
}

export type PromotionKind = "product_percent" | "bundle" | "buy_x_get_y";

export interface Promotion {
  id: string;
  form_id: string;
  name: string;
  kind: PromotionKind;
  config: {
    product_id?: string;
    percent?: number;
    product_ids?: string[];
    bundle_price_cents?: number;
    buy_qty?: number;
    get_qty?: number;
    get_percent?: number; // 100 = free
  };
  excluded_product_ids: string[];
  is_active: boolean;
}

// -------------------------------------------------------------- submissions
/**
 * Order statuses (P0-4): the EZFormz 14-status vocabulary. The stored slugs
 * for the original five (new/paid/shipped/done/cancelled) are unchanged so
 * existing rows stay valid; labels carry the EZFormz display names
 * ("Received" for new, "Completed" for done). Stock logic keys off
 * "cancelled" only (see lib/stock.ts) - keep that invariant.
 */
export type SubmissionStatus =
  | "new"
  | "on_hold"
  | "paid"
  | "ordered_from_vendor"
  | "in_production"
  | "packing"
  | "partially_shipped"
  | "ready_for_pickup"
  | "shipped"
  | "direct_vendor_shipped"
  | "done"
  | "return_received"
  | "return_refunded"
  | "cancelled";

/** All 14 statuses, in EZFormz workflow order. */
export const SUBMISSION_STATUSES: SubmissionStatus[] = [
  "new",
  "on_hold",
  "paid",
  "ordered_from_vendor",
  "in_production",
  "packing",
  "partially_shipped",
  "ready_for_pickup",
  "shipped",
  "direct_vendor_shipped",
  "done",
  "return_received",
  "return_refunded",
  "cancelled",
];

export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  new: "Received",
  on_hold: "On hold",
  paid: "Paid",
  ordered_from_vendor: "Ordered from vendor",
  in_production: "In Production",
  packing: "Packing",
  partially_shipped: "Partially Shipped",
  ready_for_pickup: "Ready for pickup",
  shipped: "Shipped",
  direct_vendor_shipped: "Direct Vendor Shipped",
  done: "Completed",
  return_received: "Return Received",
  return_refunded: "Return Refunded",
  cancelled: "Cancelled",
};

/** Statuses that mean the order has (at least partly) gone out the door. */
export const SHIPPED_STATUSES: SubmissionStatus[] = [
  "partially_shipped",
  "shipped",
  "direct_vendor_shipped",
];

export interface SubmissionItem {
  id: string;
  submission_id: string;
  product_id: string | null;
  product_name: string;
  variant_id: string | null; // null on items written before variant_id was recorded
  variant_name: string | null;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
}

export interface Submission {
  id: string;
  form_id: string;
  order_number: string | null; // short human-readable code, shown as #A1B2C3
  buyer_name: string;
  buyer_first_name: string | null;
  buyer_last_name: string | null;
  buyer_username: string | null;
  buyer_contact: string;
  buyer_notes: string | null;
  address: Record<string, string> | null;
  answers: Record<string, string | string[]>;
  shipping_option_id: string | null;
  shipping_name: string | null;
  payment_proof_url: string | null;
  payment_method: string | null; // chosen structured payment method label
  payment_verification: string | null; // buyer's TXID / cashtag for that method
  // The chosen method's payment adjustment (P0-7), signed cents: positive
  // = surcharge added to the total, negative = method discount. Already
  // included in total_cents; recorded so the seller can reconcile.
  payment_adjustment_cents: number;
  // True when the order was placed under "Request payment later" with no
  // proof or verification attached: payment is still outstanding (P0-7).
  payment_due: boolean;
  coupon_code: string | null; // first applied code (legacy single-code field)
  coupon_codes: string[]; // every code applied to the order (P0-6)
  // True while this order's coupon redemptions are counted against the
  // coupons' uses/budget (set by the set_order_coupon_state RPC; see
  // lib/coupons.ts). Mirrors stock_applied's exactly-once discipline.
  coupons_applied: boolean;
  subtotal_cents: number;
  discount_cents: number;
  // Form-wide sale breakdown (P0-5): the sale's name and the discount it
  // contributed, so the order detail can show the sale as its own line
  // instead of folding it into the combined discount total. Null/0 when no
  // sale discount applied (free shipping alone still records the name).
  sale_name: string | null;
  sale_discount_cents: number;
  shipping_cents: number;
  total_cents: number;
  promo_summary: string | null;
  status: SubmissionStatus;
  // Seller-entered tracking number(s), one per line (P0-4). Shown to the
  // buyer in the shipped / tracking emails; null until the seller adds one.
  tracking_number: string | null;
  // Private seller-only notes (P0-4). Never rendered on buyer-facing pages
  // and never included in buyer emails.
  seller_notes: string | null;
  // True while this order's quantities are decremented from product/variant
  // stock (set by the set_order_stock_state RPC; see lib/stock.ts).
  stock_applied: boolean;
  created_at: string;
  items?: SubmissionItem[];
}

// ------------------------------------------------------------------ helpers
const ORDER_NUMBER_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L

/** A short human-readable order number, e.g. "A1B2C3" (shown as #A1B2C3). */
export function generateOrderNumber(): string {
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += ORDER_NUMBER_ALPHABET[Math.floor(Math.random() * ORDER_NUMBER_ALPHABET.length)];
  }
  return out;
}

export function formatOrderNumber(orderNumber: string | null | undefined): string {
  return orderNumber ? `#${orderNumber}` : "";
}

/** Every coupon code recorded on an order (P0-6), legacy fallback included. */
export function couponDisplayCodes(
  s: Pick<Submission, "coupon_codes" | "coupon_code">,
): string[] {
  if (s.coupon_codes && s.coupon_codes.length) return s.coupon_codes;
  return s.coupon_code ? [s.coupon_code] : [];
}

/** "coupon SAVE10" / "coupons SAVE10, EXTRA5" suffix for order displays. */
export function couponDisplayLabel(
  s: Pick<Submission, "coupon_codes" | "coupon_code">,
): string {
  const codes = couponDisplayCodes(s);
  if (codes.length === 0) return "";
  return codes.length === 1
    ? ` (coupon ${codes[0]})`
    : ` (coupons ${codes.join(", ")})`;
}

export function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function defaultBlocks(): Block[] {
  return [
    { id: uid(), type: "form_header", heading: "", subheading: "" },
    { id: uid(), type: "products" },
    { id: uid(), type: "customer_info" },
    { id: uid(), type: "coupon" },
    { id: uid(), type: "payment_instructions", text: "" },
  ];
}
