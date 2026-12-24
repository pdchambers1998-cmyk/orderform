// Shared domain types for OrderForm (reference-parity feature set, original design).

import { normalizePublicImageUrl } from "./image-url";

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
  | "file_upload"
  // P1-9 tranche 2 (audit §3 BASIC): date/time native inputs; slider =
  // range with min/max/step/start/show-value; multi_select = the reference product
  // "Multiple Choice" (answer is a list); image_choice = image-card
  // options, single or multiple; hidden = seller-set value (fixed and/or
  // URL parameter), never rendered to the buyer; calculation = computed
  // from other numeric fields (lib/calculations.ts, never pricing);
  // poll = one-pick question with per-option counts for the seller.
  | "date"
  | "time"
  | "slider"
  | "multi_select"
  | "image_choice"
  | "hidden"
  | "calculation"
  | "poll";

/**
 * Non-singleton content blocks: consent checkboxes and read-only panels.
 * Tranche 2 adds the LAYOUT inventory (heading, hyperlink, divider,
 * image, section, page_break) and agreement (heading + separately
 * recorded consent items; the single-checkbox confirmation block is
 * unchanged for existing forms).
 */
export type ContentBlockType =
  | "confirmation"
  | "text_panel"
  | "countdown"
  | "heading"
  | "hyperlink"
  | "divider"
  | "image"
  | "section"
  | "agreement"
  | "page_break";

export type BlockType = SingletonBlockType | FieldBlockType | ContentBlockType;

/** The reference method-type list (audit §5). "custom" = anything else. */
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

/** The default verification field label for hash-confirmation methods. */
export const DEFAULT_VERIFICATION_LABEL = "Transaction hash / TXID";

/**
 * The label the buyer-facing verification (TXID) field carries for this
 * method: the seller's custom verification_label when they set one, and
 * the platform default for hash-confirmation methods otherwise. Before
 * the launch-test fix round, every surface gated the TXID field (and its
 * required check, client and server) on a non-empty custom label, so a
 * crypto method created in the builder - whose label starts empty -
 * collected no TXID at all (LAUNCH-TEST-2026-12-18 #29).
 */
export function verificationLabelFor(m: PaymentMethod): string {
  const custom = m.verification_label?.trim();
  if (custom) return custom;
  return methodConfirmation(m) === "hash" ? DEFAULT_VERIFICATION_LABEL : "";
}

/**
 * The buyer-facing name of a payment method, composed once for every
 * surface (checkout radios, confirmation screens): the method's label
 * (falling back to its type's name), with the network appended only
 * when it adds information - a network already named in the label is
 * not repeated (LAUNCH-TEST-2026-12-18 #24: "Bitcoin Crypto/Bitcoin
 * Bitcoin", "Cash App Cash App").
 */
export function paymentMethodDisplayLabel(m: PaymentMethod): string {
  const typeLabel =
    PAYMENT_METHOD_TYPES.find((t) => t.value === m.type)?.label ?? "";
  const name = (m.label ?? "").trim() || typeLabel || "Payment method";
  const network = (m.network ?? "").trim();
  if (!network) return name;
  const lowerName = name.toLowerCase();
  const lowerNetwork = network.toLowerCase();
  if (lowerName.includes(lowerNetwork) || lowerNetwork.includes(lowerName))
    return name;
  return `${name} (${network})`;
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

/**
 * Calculation field config (P1-9 tranche 2). The parity doc's reference
 * model is a formula over `{Field Label}` refs with a Number / Currency
 * / Percent display (help-doc row, PARTIAL: the formula syntax was not
 * opened in the audit). OrderForm ships the constrained model instead:
 * one operation over seller-selected numeric sources (number, slider,
 * price, rating, or other calculations, acyclic), with the same three
 * display modes. The result is displayed live, recorded with the
 * answers, and NEVER enters lib/pricing.ts totals. Evaluation and
 * validation live in lib/calculations.ts.
 */
export interface CalculationConfig {
  operation: "sum" | "average" | "product" | "difference";
  /** Source block ids, in order (difference reads exactly two: first minus second). */
  source_ids: string[];
  display: "number" | "currency" | "percent";
}

/** One Image Choice option: a picture plus the label recorded as the answer. */
export interface ImageChoiceOption {
  label: string;
  image_url: string;
}

/** One Agreement item: its own consent checkbox, recorded separately. */
export interface AgreementItem {
  id: string;
  text: string;
  /**
   * Only items the builder marked required gate submission
   * (FIXES-ROUND-2 F4). Absent/false = an optional opt-in the buyer
   * may leave unchecked (a marketing signup, say). Items written
   * before this flag existed carry no marker and read as optional -
   * the builder opts items INTO gating, never silently out of it.
   */
  required?: boolean;
}

/** The agreement items that gate submission for this block. */
export function agreementRequiredItems(block: Block): AgreementItem[] {
  return (block.agreement_items ?? []).filter((it) => it.required);
}

/**
 * The required agreement items the buyer has not checked yet, in
 * block order. An empty list means the block may submit, however many
 * OPTIONAL items remain unchecked. Shared by both checkout renderers
 * and the submit route so client and server gate identically.
 */
export function agreementMissingRequired(
  block: Block,
  answers: Record<string, string | string[]>,
): AgreementItem[] {
  return agreementRequiredItems(block).filter(
    (it) => answers[agreementItemAnswerKey(block.id, it.id)] !== "yes",
  );
}

/**
 * Agreement answers ride in the order's answers record twice over: the
 * block's own answer is "yes" only when EVERY item is checked (so the
 * block behaves as a toggle condition source, like confirmation), and
 * each item's consent is recorded separately under this key.
 */
export function agreementItemAnswerKey(blockId: string, itemId: string): string {
  return `${blockId}__${itemId}`;
}

/** True when every agreement item is checked in these answers. */
export function agreementAllChecked(
  block: Block,
  answers: Record<string, string | string[]>,
): boolean {
  const items = block.agreement_items ?? [];
  if (items.length === 0) return false;
  return items.every((it) => answers[agreementItemAnswerKey(block.id, it.id)] === "yes");
}

/**
 * The answers map after toggling one agreement item: the item's own key
 * flips, and the block answer follows (all items checked = "yes").
 */
export function agreementToggleAnswers(
  block: Block,
  answers: Record<string, string | string[]>,
  itemId: string,
  checked: boolean,
): Record<string, string | string[]> {
  const next = { ...answers };
  next[agreementItemAnswerKey(block.id, itemId)] = checked ? "yes" : "";
  next[block.id] = agreementAllChecked(block, next) ? "yes" : "";
  return next;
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
  // slider field (P1-9 tranche 2): the documented reference settings.
  // Absent values fall back in lib/slider.ts (min 0, max 100, step 1,
  // start = min, value shown).
  slider_min?: number;
  slider_max?: number;
  slider_step?: number;
  slider_start?: number;
  slider_show_value?: boolean;
  // image_choice field (tranche 2): options carry their own image; the
  // recorded answer is the option LABEL (single string, or a list when
  // allow_multiple is on), so orders stay readable without the images.
  image_options?: ImageChoiceOption[];
  allow_multiple?: boolean;
  // hidden field (tranche 2): never rendered to the buyer. The recorded
  // value is the URL parameter named by url_param when the buyer's link
  // carries it, else hidden_value (the parity doc's model: URL parameter
  // + default value; the value is data, not a secret).
  hidden_value?: string;
  url_param?: string;
  // calculation field (tranche 2): see CalculationConfig above.
  calculation?: CalculationConfig | null;
  // agreement block (tranche 2): heading + items, each item its own
  // separately recorded consent; only items flagged required gate
  // submission (see AgreementItem.required).
  agreement_items?: AgreementItem[];
  // hyperlink block (tranche 2): link_text falls back to link_url;
  // link_style "button" renders an accent button instead of a text link.
  // Always opens in a new tab.
  link_url?: string;
  link_text?: string;
  link_style?: "link" | "button";
  // image block (tranche 2): image_url (shared with form_header) + alt.
  alt_text?: string;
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
  // form_header (builder rebuild, reference §3): display size/alignment
  // for the header text, and an optional logo shown above the title.
  // Absent = today's rendering (large, left, no logo).
  header_size?: "small" | "medium" | "large";
  header_align?: "left" | "center" | "right";
  show_logo?: boolean;
  logo_url?: string;
  // merge groups (builder rebuild, reference §4): consecutive blocks
  // sharing a group_id render inside ONE container on the public form,
  // with non-anchor members' body headings suppressed. group_name lives
  // on the group's first member (the anchor) only.
  group_id?: string | null;
  group_name?: string;
  // customer_info completeness (builder rebuild, reference §3 Name &
  // Email panel): which identity fields the block shows. Absent = shown
  // (today's behavior). The contact field is governed by show_email
  // (it is the block's email/contact field). Display name has no column
  // of its own: it rides the answers record under
  // `${block.id}__display_name` (see the submit route).
  show_full_name?: boolean;
  show_email?: boolean;
  confirm_email?: boolean;
  show_display_name?: boolean;
  show_username?: boolean;
  // address field requirements (builder rebuild, reference §3 Address
  // panel): per-field required flags keyed by the renderers' address
  // field keys (line1 = Street, line2 = Apt/Unit, city, state, postal =
  // ZIP). Absent = the field's built-in default (line2/state optional,
  // the rest required). Only consulted while the block itself is
  // required; block.required === false makes the whole address optional.
  address_required_fields?: {
    line1?: boolean;
    line2?: boolean;
    city?: boolean;
    state?: boolean;
    postal?: boolean;
  };
  /** Address: show the order-notes field with the address (default: it rides in customer_info). */
  show_order_notes?: boolean;
  /** Address: accept international addresses (state/province free text, country kept). */
  international?: boolean;
  // payment_proof (builder rebuild, reference §3/§6): when on, the
  // seller's order page offers one-click "Verify proof & mark Paid"
  // on the proof section, which flips the order to Paid.
  auto_mark_paid?: boolean;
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
  "date",
  "time",
  "slider",
  "multi_select",
  "image_choice",
  "hidden",
  "calculation",
  "poll",
];

export const CONTENT_BLOCK_TYPES: ContentBlockType[] = [
  "confirmation",
  "text_panel",
  "countdown",
  "heading",
  "agreement",
  "hyperlink",
  "divider",
  "image",
  "section",
  "page_break",
];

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
  // Appearance tab (builder rebuild, reference §6). All optional;
  // absent = today's rendering.
  /** Card/surface color for the floating form card on image backgrounds. */
  surface_color?: string;
  /** Page text color override (the shell's inherited text color). */
  text_color?: string;
  /** Content column max width in px (list layout); absent = 576 (max-w-xl). */
  form_width?: number;
  /** Vertical spacing between form sections in px; absent = the renderer's default rhythm. */
  section_spacing?: number;
  /** Image-background treatment (Background sub-tab): white overlay color + strength, blur, image opacity. */
  bg_overlay_color?: string;
  bg_overlay_opacity?: number; // 0-100
  bg_blur?: number; // px
  bg_image_opacity?: number; // 0-100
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
/**
 * The ONE booth model (unified Dec 18, 2026): there is no group-buy vs
 * storefront mode anymore. Every booth is built from the same blocks,
 * products, payments, coupons, and sale, and the only layout choice is
 * how the PRODUCTS area renders: "list" = the stacked order sheet
 * (PublicOrderForm), "store" = the browsable store with search,
 * categories, and a cart (Storefront). Everything else (blocks pages and
 * extras, coupons, sale, payment methods, MOQ) behaves identically in
 * both layouts.
 */
export type ProductLayout = "list" | "store";

// ------------------------------------------------------------- form-wide sale
/**
 * How the form-wide sale combines with product/variant promos (product
 * sale prices, bulk tiers, and Promotions) when both match, the reference Sales
 * tab wording: "Keep only the better discount" / "Stack" / "Replace".
 */
export type SalePromoInteraction = "better" | "stack" | "replace";

export interface SaleTierBase {
  kind: "percent" | "fixed"; // percent off (1-100) or a fixed amount off (cents)
  value: number;
}

/** "Spend at least $X, get Y off" (the reference product: Subtotal tiers). */
export interface SaleSubtotalTier extends SaleTierBase {
  threshold_cents: number;
}

/** "Buy at least N items, get Y off" (the reference product: Quantity tiers). */
export interface SaleQuantityTier extends SaleTierBase {
  min_quantity: number;
}

/**
 * The form-wide sale (P0-5, the reference Sales tab). Lives in FormSettings JSON:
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

/**
 * The free-shipping offer's threshold in cents, or null when the
 * offer is off (round 3, launch-test #35). Since fix #12 the
 * threshold is a standalone store policy: it lives on the sale
 * record but applies whether or not the form-wide sale is active,
 * which is exactly the condition the pricing engine zeroes shipping
 * on (enabled + threshold set + merchandise total reaches it). The
 * public renderers use this to announce the offer up front instead
 * of only revealing it in the totals once the threshold is met.
 */
export function freeShippingOfferCents(
  sale: Pick<FormSale, "free_shipping_enabled" | "free_shipping_threshold_cents"> | null | undefined,
): number | null {
  if (!sale || !sale.free_shipping_enabled) return null;
  const t = sale.free_shipping_threshold_cents;
  return t != null && t >= 0 ? t : null;
}

/**
 * Product Display settings (P1-10, audit §4 Display tab). Lives in
 * FormSettings JSON like the sale: one display config per form, saved
 * wholesale through the builder, no table needed. Every field is
 * optional; resolveProductDisplay() supplies the defaults, and the two
 * nullable fields use null for "legacy behavior" so forms saved before
 * P1-10 render exactly as they did until the seller sets them.
 */
export type ProductDisplayStyle = "individual" | "dropdown"; // Individual / Dropdown buy multiple
export type ProductImageSize = "small" | "medium" | "large" | "square" | "original"; // 120 / 200 / 320 / Square 1:1 / Original
export type QuantityInputStyle = "number" | "dropdown"; // Number Input / Dropdown preset

export interface ProductDisplaySettings {
  display_style?: ProductDisplayStyle;
  image_size?: ProductImageSize | null; // null/absent = each surface's legacy size
  /** Buyer Low Stock Display: "Shows 'X left' when stock is at or below this number. Use 0 to hide it." Null/absent = legacy (always show the count). */
  low_stock_threshold?: number | null;
  quantity_style?: QuantityInputStyle;
  /** Tags tab (builder rebuild): show tag badges on products. Absent = shown. */
  show_tags?: boolean;
  /** Tags tab: products carrying this tag label sort first on public pages. Absent = catalog order. */
  tags_first?: string;
  /** Store grid column count (launch-test fix #15): 1, 2, or 3. Null/absent = the responsive default (2, then 3 on wide screens). */
  columns?: 1 | 2 | 3 | null;
}

export interface ResolvedProductDisplay {
  display_style: ProductDisplayStyle;
  image_size: ProductImageSize | null;
  low_stock_threshold: number | null;
  quantity_style: QuantityInputStyle;
  show_tags: boolean;
  tags_first: string | null;
  columns: 1 | 2 | 3 | null;
}

export function resolveProductDisplay(
  settings: FormSettings | null | undefined,
): ResolvedProductDisplay {
  const d = settings?.product_display;
  const imageSizes: ProductImageSize[] = ["small", "medium", "large", "square", "original"];
  return {
    display_style: d?.display_style === "dropdown" ? "dropdown" : "individual",
    image_size:
      d?.image_size != null && imageSizes.includes(d.image_size) ? d.image_size : null,
    low_stock_threshold:
      typeof d?.low_stock_threshold === "number" ? d.low_stock_threshold : null,
    quantity_style: d?.quantity_style === "dropdown" ? "dropdown" : "number",
    show_tags: d?.show_tags !== false,
    tags_first:
      typeof d?.tags_first === "string" && d.tags_first.trim() ? d.tags_first.trim() : null,
    columns: d?.columns === 1 || d?.columns === 2 || d?.columns === 3 ? d.columns : null,
  };
}

/**
 * Order a product list for public display honoring the Tags tab's
 * "products with this tag show first" (builder rebuild). A stable
 * partition: tagged products keep their relative catalog order, as do
 * the rest. No tag configured = the input order, untouched.
 */
export function sortProductsTagsFirst<T extends Product>(
  products: T[],
  tagsFirst: string | null | undefined,
): T[] {
  if (!tagsFirst) return products;
  const tagged: T[] = [];
  const rest: T[] = [];
  for (const p of products) {
    (productTags(p).includes(tagsFirst) ? tagged : rest).push(p);
  }
  return [...tagged, ...rest];
}

/** One category shelf for the list layout's grouped rendering (#32). */
export interface ProductCategoryGroup<T> {
  /** The trimmed category name, or null for the uncategorized tail. */
  category: string | null;
  /**
   * The heading to render above the group, or null to render none.
   * Categorized groups head with their category name. The
   * uncategorized group heads "Other" ONLY when at least one real
   * category exists (so the tail cannot be mistaken for part of the
   * last category); when nothing is categorized it is the single
   * group and renders headless, exactly like the pre-#32 flat list.
   */
  heading: string | null;
  products: T[];
}

/**
 * Group products under their categories for the list layout (round 3,
 * launch-test #32; categories previously rendered only in the store
 * layout). Groups appear in the order categories first appear in the
 * given list, products keep their relative order inside a group, and
 * uncategorized products always form the last group. Callers pass the
 * list in its rendered order (the list renderer groups AFTER its
 * tags-first sort, so a pinned product pulls its category's shelf up
 * with it and every category stays contiguous).
 */
export function groupProductsByCategory<T extends Product>(
  products: T[],
): ProductCategoryGroup<T>[] {
  const groups: ProductCategoryGroup<T>[] = [];
  const byCategory = new Map<string, ProductCategoryGroup<T>>();
  let uncategorized: ProductCategoryGroup<T> | null = null;
  for (const p of products) {
    const c = p.category?.trim() || null;
    if (!c) {
      if (!uncategorized)
        uncategorized = { category: null, heading: null, products: [] };
      uncategorized.products.push(p);
      continue;
    }
    let g = byCategory.get(c);
    if (!g) {
      g = { category: c, heading: c, products: [] };
      byCategory.set(c, g);
      groups.push(g);
    }
    g.products.push(p);
  }
  if (uncategorized && uncategorized.products.length > 0) {
    if (groups.length > 0) uncategorized.heading = "Other";
    groups.push(uncategorized);
  }
  return groups;
}

/**
 * The stock count a buyer should see as "X left", or null to show
 * nothing (P1-10). With the form's Buyer Low Stock Display threshold
 * unset, legacy behavior: the tracked count itself (each surface keeps
 * its own presentation). With it set: the count only when stock is
 * tracked, positive, and at or below the threshold; a threshold of 0
 * hides the display entirely. Sold-out (0) is a separate state the
 * surfaces already render on their own.
 */
export function lowStockCount(
  stock: number | null | undefined,
  threshold: number | null | undefined,
): number | null {
  if (stock == null) return null;
  if (threshold == null) return stock;
  if (threshold <= 0) return null;
  return stock > 0 && stock <= threshold ? stock : null;
}

/**
 * The on-hand count a product card's prominent inventory chip shows
 * (Specimen fix round): the tightest tracked pool the buyer draws
 * from. With a selected variant, the variant's tracked stock caps
 * the product's, the same min the quantity controls enforce
 * (variantMax / capFor) and the same two pools checkout enforces
 * (the submit pre-checks and the set_order_stock_state RPC, which
 * debits the shared product pool and the variant pool together);
 * without a selection, the product's own stock. A variant that does not track stock leaves the product pool
 * in charge, and vice versa. Returns null to render no chip: nothing
 * is tracked, or the count is hidden by the form's Buyer Low Stock
 * Display threshold (lowStockCount semantics). A tracked stock of 0
 * comes back as 0 so the surfaces render the sold-out treatment;
 * sold out is never hidden by the threshold.
 */
export function cardStockCount(
  product: Pick<Product, "stock_quantity">,
  variant: ProductVariant | null | undefined,
  threshold: number | null | undefined,
): number | null {
  let stock: number | null = product.stock_quantity ?? null;
  if (variant) {
    const vs = variantStock(variant);
    if (vs != null) stock = stock == null ? vs : Math.min(stock, vs);
  }
  if (stock == null) return null;
  if (stock <= 0) return 0;
  return lowStockCount(stock, threshold);
}

export interface FormSettings {
  moq: number; // minimum total item quantity, 0 = none (applies in BOTH layouts)
  currency: string;
  seller_email_notify: boolean;
  success_message?: string;
  /** Thank You heading (launch-test fix #18): the success screen's heading, above success_message. Absent = "Order placed". */
  thank_you_heading?: string;
  /**
   * Legacy mode flag, kept only as the fallback for product_layout on
   * forms saved before the unification. New saves write product_layout
   * (and may keep writing the derived mode for stale external readers);
   * behavior always follows productLayout(), never this field directly.
   */
  mode?: FormMode;
  /** How the products area renders: "list" (order sheet) or "store" (browsable store). Absent = derive from the legacy mode. */
  product_layout?: ProductLayout;
  store_layout?: StoreLayout; // store-layout catalog arrangement (stacked cards vs grid tiles); absent = "stacked"
  cover_step?: boolean; // true = public form opens on a cover screen (Step 1 of 2)
  cover_size?: "natural" | "big"; // "big" = cover image renders in a taller 3:2 frame (center-cropped); absent = natural aspect
  sale?: FormSale; // form-wide sale (P0-5); absent = no sale configured
  allow_multiple_coupons?: boolean; // buyers may stack up to 5 codes (P0-6); absent/false = a new code replaces the current one
  request_payment_later?: boolean; // "Let buyers place orders now and request payment later." (P0-7); absent/false = payment confirmation is due at checkout per each method's rules
  product_display?: ProductDisplaySettings; // Display tab (P1-10); absent = legacy defaults
  shipping_required?: boolean; // Products > Shipping tab (builder rebuild): buyers must pick a shipping method when options exist; absent = required
  buyer_confirmation_email?: boolean; // Settings > Confirmation Email (builder rebuild): send the buyer a confirmation email on order; absent = sent
  buyer_edits?: boolean; // Settings > Order Edits (builder rebuild): buyers may edit a Received order from My Purchases; absent = allowed
  hide_sold_out?: boolean; // Appearance (builder rebuild): hide sold-out products from public catalogs; absent = shown with their sold-out state
}

export const DEFAULT_SETTINGS: FormSettings = {
  moq: 0,
  currency: "USD",
  seller_email_notify: true,
  mode: "group_buy",
  // Deliberately no product_layout: productLayout() derives "list" from
  // the mode above, and pinning it here would mask the legacy-mode
  // fallback for pre-unification forms whose settings predate the field.
};

/**
 * The effective product layout for a booth: the explicit product_layout
 * wins; otherwise the legacy mode decides ("storefront" -> "store",
 * anything else -> "list"), so every form saved before the unification
 * renders exactly as it did.
 */
export function productLayout(form: { settings?: FormSettings | null }): ProductLayout {
  const layout = form.settings?.product_layout;
  if (layout === "list" || layout === "store") return layout;
  return form.settings?.mode === "storefront" ? "store" : "list";
}

/**
 * Back-compat wrapper over productLayout(): "store" -> "storefront",
 * "list" -> "group_buy". No longer the behavior driver anywhere in the
 * app; kept so external API consumers reading a form's mode keep
 * working.
 */
export function formMode(form: { settings?: FormSettings | null }): FormMode {
  return productLayout(form) === "store" ? "storefront" : "group_buy";
}

/** The storefront catalog layout; anything unset or unknown is "stacked". */
export function storeLayout(form: { settings?: FormSettings | null }): StoreLayout {
  return form.settings?.store_layout === "grid" ? "grid" : "stacked";
}

// -------------------------------------------------------------------- form
export type FormStatus = "draft" | "published";

export interface BoothForm {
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
/**
 * One per-variant bulk tier (P1-10, audit §4 BULK panel): "Buy N" at a
 * discount off the variant's unit price. kind "percent" = percent off
 * the unit; "fixed_each" = cents off each unit; "fixed_total" = cents
 * off the line total (the engine spreads it across the line's units,
 * floored per unit, so unit_price_cents x quantity stays the line total:
 * the discount can land up to quantity-1 cents short of the configured
 * amount). value is a percent (1-100) or cents, per kind.
 */
export interface VariantBulkTier {
  min_qty: number;
  kind: "percent" | "fixed_each" | "fixed_total";
  value: number;
}

export const VARIANT_BULK_KIND_OPTIONS: { value: VariantBulkTier["kind"]; label: string }[] = [
  { value: "percent", label: "% off" },
  { value: "fixed_each", label: "$ off each" },
  { value: "fixed_total", label: "$ off line total" },
];

/** The reference BULK panel's default tier: "Buy 5 = 10% off" (audit §4). */
export const DEFAULT_VARIANT_BULK_TIER: VariantBulkTier = {
  min_qty: 5,
  kind: "percent",
  value: 10,
};

/**
 * One batch/COA entry on a variant: the batch (or lot / accession) the
 * buyer receives, plus the hosted COA file for that batch when one
 * exists. A variant can carry several entries when its stock mixes
 * batches. An entry with a batch but no URL renders as "COA not
 * available" on the public card.
 */
export interface VariantCoa {
  batch?: string;
  url?: string;
  /** The vendor that batch came from, disclosed next to the batch. */
  vendor?: string;
}

/** The variant's COA entries, trimmed, with fully empty entries dropped. */
export function variantCoas(v: ProductVariant): VariantCoa[] {
  return (v.coas ?? [])
    .map((c) => ({
      batch: c.batch?.trim() || undefined,
      url: c.url?.trim() || undefined,
      vendor: c.vendor?.trim() || undefined,
    }))
    .filter((c) => c.batch || c.url || c.vendor);
}

export interface ProductVariant {
  id: string;
  name: string;
  price_cents: number;
  stock_quantity?: number | null; // null/absent = untracked (always available)
  // P1-10 (audit §4 variant row): the infinity toggle, the seller's
  // low-stock alert threshold, the per-order cap, the Published toggle,
  // the Note chip's buyer-visible note, the SALE panel, and the BULK
  // panel's per-variant tiers. All ride the variants JSONB.
  /** Infinity toggle: stock is not tracked for this variant. Wins over stock_quantity when true. */
  unlimited?: boolean;
  /** LOW ALERT: seller-facing flag when tracked stock is at or below this. */
  low_stock_alert?: number | null;
  /** MAX/ORDER: maximum units of this variant per order; null/absent = no cap. */
  max_per_order?: number | null;
  /** Published toggle; absent = published (pre-P1-10 variants). */
  published?: boolean;
  /** Note chip: a short note shown to buyers with this variant. */
  note?: string;
  /** SALE panel: sale price while the sale is live (see variantSaleLive). */
  sale_price_cents?: number | null;
  /**
   * SALE panel: when the variant sale ends, an ISO instant. The builder
   * collects a date + time as America/Chicago wall clock ("Times in
   * America/Chicago", audit §4) and converts; an expired sale falls back
   * to the regular price everywhere. Null/absent = the sale runs until
   * removed.
   */
  sale_ends_at?: string | null;
  /** BULK panel: this variant's own bulk tiers (see lib/pricing.ts precedence). */
  bulk_tiers?: VariantBulkTier[];
  /** COA panel: batch numbers and COA file links for this variant. */
  coas?: VariantCoa[];
}

/** True when the variant is offered at checkout (absent flag = published). */
export function variantPublished(v: ProductVariant): boolean {
  return v.published !== false;
}

/**
 * The variant's tracked stock, or null when untracked. The infinity
 * toggle wins: an unlimited variant has no stock pool even if a stale
 * stock_quantity lingers in the JSON.
 */
export function variantStock(v: ProductVariant): number | null {
  if (v.unlimited) return null;
  return v.stock_quantity ?? null;
}

/** True when a variant tracks stock and has none left. */
export function variantOutOfStock(v: ProductVariant): boolean {
  const stock = variantStock(v);
  return stock != null && stock <= 0;
}

/**
 * The stock a buyer can actually draw from for one variant. Product
 * stock is a SHARED pool: every order line debits it alongside its
 * variant's own pool, and checkout enforces both (the submit route's
 * product pre-check sums all lines for the product against
 * product.stock_quantity, and the set_order_stock_state RPC checks
 * and decrements both pools). So a variant's effective availability
 * is the tightest tracked pool; a pool that does not track stock does
 * not constrain. Null when neither pool is tracked.
 */
export function variantEffectiveStock(
  v: ProductVariant,
  productStock: number | null | undefined,
): number | null {
  const vs = variantStock(v);
  if (vs == null) return productStock ?? null;
  if (productStock == null) return vs;
  return Math.min(vs, productStock);
}

/**
 * True when a variant cannot be ordered at all under the shared-pool
 * rule (variantEffectiveStock): some pool is tracked and the
 * effective stock is gone. Differs from variantOutOfStock when the
 * variant still has stock but the product's shared pool is empty.
 */
export function variantEffectivelyOutOfStock(
  v: ProductVariant,
  productStock: number | null | undefined,
): boolean {
  const stock = variantEffectiveStock(v, productStock);
  return stock != null && stock <= 0;
}

/**
 * Whether a whole product is sold out (Appearance > Hide sold out,
 * builder rebuild): with published variants, every published variant
 * is out of stock; without variants, the product's own tracked stock
 * is at zero. Untracked stock is never sold out. The cards keep
 * showing the sold-out state either way; this only drives the
 * optional catalog filter.
 */
export function productSoldOut(p: Product): boolean {
  const variants = (p.variants ?? []).filter(variantPublished);
  if (variants.length > 0) return variants.every((v) => variantOutOfStock(v));
  return p.stock_quantity != null && p.stock_quantity <= 0;
}

/**
 * Buyer-facing availability suffix for a variant picker option:
 * " · N available" with the variant's effective stock when it can
 * be ordered, " (Out of Stock)" when it cannot, "" when no pool is
 * tracked. Available quantities live in the picker itself (Peyton's
 * ruling, Dec 19, 2026, reversing the Dec 18 chip-only rule): every
 * size in the dropdown carries its own count, and cards that render
 * a variant picker no longer render the ON HAND chip.
 *
 * Pass the product's stock_quantity as productStock and the check
 * uses the variant's EFFECTIVE stock (variantEffectiveStock): the
 * shared product pool caps every variant at checkout, so a variant
 * whose own pool holds 48 under an empty product pool is out of
 * stock here too. Omitting productStock checks the variant's own
 * pool alone.
 *
 * The lowStockThreshold parameter predates the count-in-picker
 * rule and does not affect the result; it stays in the signature
 * so existing picker callers keep compiling unchanged.
 */
export function variantStockSuffix(
  v: ProductVariant,
  lowStockThreshold?: number | null,
  productStock?: number | null,
): string {
  const stock =
    productStock === undefined ? variantStock(v) : variantEffectiveStock(v, productStock);
  if (stock == null) return "";
  if (stock <= 0) return " (Out of Stock)";
  return ` · ${stock} available`;
}

/** True when the variant's SALE panel price is in effect at `now`. */
export function variantSaleLive(v: ProductVariant, now = new Date()): boolean {
  return (
    v.sale_price_cents != null &&
    v.sale_price_cents < v.price_cents &&
    (v.sale_ends_at == null || new Date(v.sale_ends_at) > now)
  );
}

/** The variant's unit price before bulk tiers: its sale price while live, else its price. */
export function variantBasePrice(v: ProductVariant, now = new Date()): number {
  return variantSaleLive(v, now) ? (v.sale_price_cents as number) : v.price_cents;
}

/** The best (highest min_qty that the quantity reaches) variant bulk tier, or null. */
export function variantBulkTierFor(
  v: ProductVariant,
  quantity: number,
): VariantBulkTier | null {
  const tiers = [...(v.bulk_tiers ?? [])]
    .filter((t) => t.min_qty > 0 && t.value > 0)
    .sort((a, b) => b.min_qty - a.min_qty);
  for (const tier of tiers) {
    if (quantity >= tier.min_qty) return tier;
  }
  return null;
}

/**
 * Percent of a cent amount, rounded HALF-UP to the nearest cent: the
 * one rounding rule for every percent discount or surcharge in the
 * platform (coupon engine, promotions, sale tiers, bulk tiers,
 * payment adjustments, seller manual discounts). It used to floor
 * everywhere, which systematically shorted the buyer a cent whenever
 * the exact figure landed above a whole cent (10% of $38.99 is 389.9
 * cents: floored to a $3.89 discount, correctly $3.90). The +1e-9
 * guards exact-half cases against binary floating point (a true x.5
 * stored as x.4999999999 must still round up). Bases are non-negative
 * cent amounts; callers keep their own percent clamps.
 */
export function percentOfCents(baseCents: number, percent: number): number {
  return Math.floor((baseCents * percent) / 100 + 0.5 + 1e-9);
}

/**
 * A unit price after the variant's own bulk tier (P1-10). Percent and
 * $ off each reprice the unit directly; $ off line total is spread
 * across the line's units (floored per unit) so the PricedLine
 * invariant unit x quantity = line total keeps holding exactly.
 */
export function variantBulkUnitPrice(
  v: ProductVariant,
  unitCents: number,
  quantity: number,
): number {
  if (quantity <= 0 || unitCents <= 0) return unitCents;
  const tier = variantBulkTierFor(v, quantity);
  if (!tier) return unitCents;
  switch (tier.kind) {
    case "percent":
      return unitCents - percentOfCents(unitCents, Math.min(100, tier.value));
    case "fixed_each":
      return Math.max(0, unitCents - Math.round(tier.value));
    case "fixed_total":
      return Math.max(0, unitCents - Math.floor(Math.round(tier.value) / quantity));
    default:
      return unitCents;
  }
}

/**
 * Seller-facing low-stock flag (P1-10): the variant tracks stock, a LOW
 * ALERT is set, and the remaining count is at or below it.
 */
export function variantLowStock(v: ProductVariant): boolean {
  const stock = variantStock(v);
  return stock != null && v.low_stock_alert != null && stock <= v.low_stock_alert;
}

/**
 * The discount kinds a product-level bulk tier can carry (round 3,
 * launch-test #33). "fixed_price" is the original shape ("Buy N at
 * $X each"); the other three mirror the per-variant tiers
 * (VariantBulkTier) exactly: "percent" = percent off the unit,
 * "fixed_each" = cents off each unit, "fixed_total" = cents off the
 * line total (spread across the line's units, floored per unit, so
 * unit_price_cents x quantity stays the line total).
 */
export type ProductBulkTierKind =
  | "fixed_price"
  | "percent"
  | "fixed_each"
  | "fixed_total";

export const PRODUCT_BULK_KIND_OPTIONS: { value: ProductBulkTierKind; label: string }[] = [
  { value: "fixed_price", label: "$ each" },
  { value: "percent", label: "% off" },
  { value: "fixed_each", label: "$ off each" },
  { value: "fixed_total", label: "$ off line total" },
];

/**
 * One product-level bulk tier, in either of two stored shapes:
 *  - legacy: { min_qty, price_cents } with NO kind — a fixed unit
 *    price. This is what every tier saved before round 3 looks like,
 *    and it keeps working unchanged (kind absent reads as
 *    "fixed_price").
 *  - discount kinds: { min_qty, kind, value }, where value is a
 *    percent (1-100) for "percent" or cents for the fixed kinds;
 *    price_cents is absent and ignored.
 * Precedence (unchanged from the fixed-price-only era, now documented
 * in lib/pricing.ts): the product tier set is the BASE tier set for
 * every line of the product — variant-less lines stop here, and a
 * variant's own bulk tiers discount on top of the product-tier price.
 */
export interface PricingTier {
  min_qty: number;
  /** Fixed unit price in cents; only meaningful for kind "fixed_price" (or absent). */
  price_cents?: number;
  kind?: ProductBulkTierKind;
  /** Percent (1-100) or cents, per kind; unused for "fixed_price". */
  value?: number;
}

/** The tier's effective kind: no kind stored = the legacy fixed unit price. */
export function productTierKind(t: PricingTier): ProductBulkTierKind {
  return t.kind ?? "fixed_price";
}

/**
 * True when the tier can ever fire. Mirrors variantBulkTierFor's
 * validity filter (min_qty at least 1, a positive discount); a
 * fixed-price tier additionally needs a non-negative price (a
 * negative legacy price was a save-validation error and now simply
 * never fires instead of pricing a line below zero).
 */
function productTierValid(t: PricingTier): boolean {
  if (!(t.min_qty >= 1)) return false;
  if (productTierKind(t) === "fixed_price")
    return t.price_cents != null && t.price_cents >= 0;
  return (t.value ?? 0) > 0;
}

/** The best (highest min_qty that the quantity reaches) product bulk tier, or null. */
export function productBulkTierFor(
  p: Product,
  quantity: number,
): PricingTier | null {
  const tiers = [...(p.pricing_tiers ?? [])]
    .filter(productTierValid)
    .sort((a, b) => b.min_qty - a.min_qty);
  for (const tier of tiers) {
    if (quantity >= tier.min_qty) return tier;
  }
  return null;
}

/**
 * A unit price after the product's bulk tier. fixed_price reprices
 * the unit with Math.min, so a tier can never raise the price over a
 * live product/variant sale price; the discount kinds mirror
 * variantBulkUnitPrice exactly.
 */
export function productTierUnitPrice(
  p: Product,
  unitCents: number,
  quantity: number,
): number {
  if (quantity <= 0 || unitCents <= 0) return unitCents;
  const tier = productBulkTierFor(p, quantity);
  if (!tier) return unitCents;
  switch (productTierKind(tier)) {
    case "percent":
      return unitCents - percentOfCents(unitCents, Math.min(100, tier.value ?? 0));
    case "fixed_each":
      return Math.max(0, unitCents - Math.round(tier.value ?? 0));
    case "fixed_total":
      return Math.max(0, unitCents - Math.floor(Math.round(tier.value ?? 0) / quantity));
    default: // fixed_price
      return Math.min(unitCents, tier.price_cents ?? unitCents);
  }
}

/**
 * Buyer-facing one-tier summary: "5+ at $22.00 each" (fixed price),
 * "5+ at 10% off", "5+ at $2.00 off each", "5+ at $10.00 off the line".
 */
export function pricingTierLabel(t: PricingTier): string {
  switch (productTierKind(t)) {
    case "percent":
      return `${t.min_qty}+ at ${t.value ?? 0}% off`;
    case "fixed_each":
      return `${t.min_qty}+ at ${formatMoney(t.value ?? 0)} off each`;
    case "fixed_total":
      return `${t.min_qty}+ at ${formatMoney(t.value ?? 0)} off the line`;
    default:
      return `${t.min_qty}+ at ${formatMoney(t.price_cents ?? 0)} each`;
  }
}

export interface Product {
  id: string;
  form_id: string;
  name: string;
  description: string | null;
  image_url: string | null; // cover image (kept in sync with image_urls[0])
  image_urls: string[]; // all gallery images; first entry is the cover (max 8, audit §4 "Photos 0/8")
  label: string | null;
  category: string | null; // category/shelf name, null = uncategorized: grouped under a heading in the list layout (#32), a filter/search shelf in the store layout
  price_cents: number;
  compare_at_cents: number | null;
  sale_price_cents: number | null;
  sale_ends_at: string | null;
  variants: ProductVariant[];
  pricing_tiers: PricingTier[];
  stock_quantity: number | null; // null = unlimited
  sort_order: number;
  is_active: boolean;
  // P1-10 (audit §4 product editor): Volume/Size text shown to buyers,
  // up to 8 outbound Links, and tag badges (defaults in
  // DEFAULT_PRODUCT_TAGS plus seller customs). Columns added by
  // supabase/migration-2026-12-17-products.sql (NOT run at build time);
  // absent on rows read before it runs.
  volume_size?: string | null; // e.g. "30 capsules, 10 ml"
  links?: string[]; // up to 8 URLs
  tags?: string[]; // badge labels shown above the product
  // Per-product Sold goal (builder rebuild gap, closed by
  // supabase/migration-2026-12-18-sold-goals.sql, NOT run at build
  // time): the group-buy goal in units. Null/absent = no goal. When
  // set, the public card shows a sold/goal progress bar and the
  // MOQ Progress block lists the product in its per-product section;
  // counts come from the product_sold_counts RPC (lib/sold-goals.ts).
  sold_goal?: number | null;
}

/** The Tags tab's default tags (audit §4): 🔥 Best Seller, 🆕 New, ⭐ Popular, ⚡ Limited. */
export const DEFAULT_PRODUCT_TAGS: { label: string; emoji: string }[] = [
  { label: "Best Seller", emoji: "🔥" },
  { label: "New", emoji: "🆕" },
  { label: "Popular", emoji: "⭐" },
  { label: "Limited", emoji: "⚡" },
];

/** The product's tags as clean labels (trimmed, non-empty, deduped). */
export function productTags(p: Product): string[] {
  const seen: string[] = [];
  for (const t of p.tags ?? []) {
    const label = typeof t === "string" ? t.trim() : "";
    if (label && !seen.includes(label)) seen.push(label);
  }
  return seen;
}

/**
 * The product's outbound links as clean URLs (trimmed, non-empty,
 * http(s) only, max 8). The scheme filter matches save validation, so
 * a link stored through any path (builder, API) can never render as a
 * non-web href on a buyer surface.
 */
export function productLinks(p: Product): string[] {
  return (p.links ?? [])
    .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 8);
}

/** Every image for a product: the gallery list, falling back to the cover. */
export function productImages(p: Product): string[] {
  // Stored URLs are host-normalized on the way out (lib/image-url): a
  // URL written against a foreign Supabase project resolves against
  // the configured project instead of rendering broken.
  const list = (p.image_urls ?? []).filter((u) => typeof u === "string" && u.trim());
  if (list.length) return list.map((u) => normalizePublicImageUrl(u));
  return p.image_url ? [normalizePublicImageUrl(p.image_url)] : [];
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
 * The published variant a line names, or null when the line is the base
 * product. An unpublished variant resolves to null here too: it is not
 * offered, so nothing may price against it (the pricing engine drops
 * such lines; the submit route refuses them outright).
 */
export function publishedVariantFor(
  p: Product,
  variantId: string | null,
): ProductVariant | null {
  if (!variantId) return null;
  const variant = p.variants.find((v) => v.id === variantId) ?? null;
  return variant && variantPublished(variant) ? variant : null;
}

/**
 * The undiscounted unit price: variant price, or the product's list price.
 * No product sale price, no variant sale price, no bulk tiers of either
 * kind. The pricing engine uses this as the base when the form-wide sale
 * replaces (or out-bids) the catalog promos.
 */
export function listUnitPriceFor(p: Product, variantId: string | null): number {
  const variant = publishedVariantFor(p, variantId);
  return variant ? variant.price_cents : p.price_cents;
}

/**
 * Unit price for a line, the catalog half of the pricing precedence
 * (see lib/pricing.ts for the full order):
 *  1. the variant's sale price while its SALE panel is live, else the
 *     variant price; for base lines, the product's sale/base price;
 *  2. the product's bulk tiers reprice/discount the unit (best tier):
 *     a fixed unit price (min, so it never raises the price), or a
 *     percent / $ off each / $ off line total discount (#33). The
 *     product tier set is the base tier set for EVERY line of the
 *     product, variant lines included;
 *  3. the variant's own bulk tier discounts that unit further
 *     (P1-10), so a variant with no tiers of its own is priced by the
 *     product tiers alone.
 */
export function unitPriceFor(
  p: Product,
  variantId: string | null,
  quantity: number,
  now = new Date(),
): number {
  const variant = publishedVariantFor(p, variantId);
  let price = variant ? variantBasePrice(variant, now) : effectiveBasePrice(p, now);
  price = productTierUnitPrice(p, price, quantity);
  if (variant) price = variantBulkUnitPrice(variant, price, quantity);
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
 * Coupon kinds (P0-6, the reference product's 11 templates collapse into these engines):
 * the discount target differs per kind; every kind may ALSO carry a
 * shipping discount (the reference product puts "Shipping discount None/%/Fixed/Free"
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
 * Order statuses (P0-4): the reference 14-status vocabulary. The stored slugs
 * for the original five (new/paid/shipped/done/cancelled) are unchanged so
 * existing rows stay valid; labels carry the reference display names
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

/** All 14 statuses, in reference workflow order. */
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
  // The buyer's account when they checked out signed in (P1-12).
  // Column added by supabase/migration-2026-12-18-buyer-accounts.sql
  // (NOT run at build time); absent (undefined) on rows read before it
  // runs, null on guest orders. Purchases ALSO belong to an account by
  // the email-claim rule (see lib/purchases.ts) - user_id is the stamp,
  // not the whole ownership story.
  user_id?: string | null;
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
  // Seller-applied adjustments (P1-11, Edit Order): the seller's own
  // manual discount and/or seller-applied coupon on this order, recorded
  // separately from the buyer's coupons so the two never blur in the
  // totals breakdown. Column added by
  // supabase/migration-2026-12-17-order-edits.sql (NOT run at build
  // time); absent (undefined) on rows read before it runs.
  adjustments?: OrderAdjustments | null;
  // Append-only seller edit history (P1-11): one entry per saved edit,
  // each with its field-level changes and the total before/after. Same
  // migration as above; absent on rows read before it runs.
  edit_history?: OrderEditEntry[] | null;
  created_at: string;
  items?: SubmissionItem[];
}

// ------------------------------------------------------- order edits (P1-11)
/**
 * A seller-applied discount as the seller entered it: percent of the
 * merchandise total after every engine discount, or a fixed amount in
 * cents. `discount_cents` is what the saved edit actually took off,
 * recomputed by the server on every edit (never trusted from a client).
 */
export interface SellerDiscount {
  kind: "percent" | "fixed";
  value: number; // percent 1-100, or cents for fixed
  discount_cents: number;
}

/**
 * A coupon the SELLER applied to an order from the order editor, with
 * the coupon's limits bypassed (the reference product help docs: seller-applied
 * coupons ignore limits). Recorded here only: it deliberately does NOT
 * create a coupon_redemptions row or move the coupon's uses/budget
 * counters, because those counters track BUYER redemptions and the
 * limit checks are built on them. discount_cents is the total it
 * granted on this order (merchandise + shipping), as priced by the
 * engine.
 */
export interface SellerCouponRecord {
  coupon_id: string;
  code: string;
  discount_cents: number;
}

/** The current seller-adjustment state of an order (P1-11). */
export interface OrderAdjustments {
  seller_discount: SellerDiscount | null;
  seller_coupon: SellerCouponRecord | null;
}

/** One field-level change inside an edit-history entry. */
export interface OrderEditChange {
  field: string; // machine key: "items", "buyer_name", "address.city", ...
  label: string; // human phrase: "Widget (10 mg) quantity"
  from: string | null;
  to: string | null;
}

/** One saved edit (P1-11). Stored in submissions.edit_history. */
export interface OrderEditEntry {
  at: string; // ISO timestamp of the save
  actor: string; // auth user id of whoever saved the edit
  actor_email: string | null;
  // Who made the edit (P1-12): "seller" for the P1-11 editor (and for
  // every entry written before buyer edits existed), "buyer" for a
  // buyer's Edit Your Order save. Absent = seller.
  actor_kind?: "seller" | "buyer";
  changes: OrderEditChange[];
  total_before_cents: number;
  total_after_cents: number;
  buyer_notified: boolean; // the "email buyer about this change" box was on
  // Buyer edits always email the SELLER instead (P1-12); recorded here
  // so the history can say which notification a save produced.
  seller_notified?: boolean;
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
