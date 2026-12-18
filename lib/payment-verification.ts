import { methodConfirmation, type PaymentMethod } from "./types";

/**
 * Payment verification validation (FIXES.md fix 1): the one shared place
 * that decides whether a buyer-supplied payment verification value is
 * shaped like what the chosen method actually collects. Used by the
 * group-buy renderer (components/PublicOrderForm.tsx), the storefront
 * checkout (components/CheckoutForm.tsx), and authoritatively by
 * app/api/submit/route.ts.
 *
 * Only "hash" confirmation methods (see methodConfirmation in
 * lib/types.ts) are format-checked: their verification value is a
 * transaction hash / TXID. "screenshot" methods take a free-text handle
 * or note in the verification field (the uploaded proof image is their
 * evidence), so their values pass through untouched.
 *
 * Formats by chain, resolved from the method's label + network text:
 * - EVM chains and Bitcoin, plus the other 64-hex chains (Litecoin,
 *   Dogecoin, XRP, BNB, TRON, Polygon, Arbitrum, Avalanche): exactly 64
 *   hex characters. A leading "0x" is accepted input and is stripped by
 *   normalization, so the stored value is always the bare hash.
 * - Solana: a base58 signature, 64-88 characters (base58 excludes
 *   0, O, I and l).
 * - Any other crypto label: a documented fallback of 32-128 characters
 *   of letters, digits, "-" or "_" (the plausible TXID alphabet), so an
 *   unlisted chain still gets a sanity check instead of none.
 */
export type TxidFormat = "hex64" | "solana" | "generic";

const SOLANA_TEXT = /\bsolana\b|\bsol\b/i;
const HEX_CHAIN_TEXT =
  /\b(ethereum|eth|bitcoin|btc|litecoin|ltc|dogecoin|doge|xrp|ripple|bnb|binance|tron|trx|polygon|matic|arbitrum|avalanche|avax)\b/i;

export function txidFormatFor(method: PaymentMethod): TxidFormat {
  const text = `${method.label ?? ""} ${method.network ?? ""}`;
  if (SOLANA_TEXT.test(text)) return "solana";
  if (HEX_CHAIN_TEXT.test(text)) return "hex64";
  return "generic";
}

const HEX64_RE = /^[0-9a-fA-F]{64}$/;
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]+$/;
const GENERIC_RE = /^[A-Za-z0-9_-]{32,128}$/;

function stripHexPrefix(v: string): string {
  return v.replace(/^0x/i, "");
}

/**
 * The canonical form a verification value is stored and compared in:
 * trimmed, and for 64-hex chains without the optional "0x" prefix.
 * Screenshot-mode values are only trimmed (they are free text).
 */
export function normalizePaymentVerification(
  method: PaymentMethod,
  raw: string,
): string {
  const v = (raw ?? "").trim();
  if (methodConfirmation(method) !== "hash") return v;
  return txidFormatFor(method) === "hex64" ? stripHexPrefix(v) : v;
}

/**
 * Validate a buyer-supplied verification value for the chosen method.
 * Returns an error message, or null when the value is acceptable.
 * An empty value returns null: whether the field is required at all is
 * the caller's existing decision (verification label, pay-later,
 * conditional visibility), not this function's.
 */
export function validatePaymentVerification(
  method: PaymentMethod,
  raw: string,
): string | null {
  if (methodConfirmation(method) !== "hash") return null;
  const value = (raw ?? "").trim();
  if (!value) return null;
  // The classic mix-up behind FIXES.md fix 1: the buyer pastes the
  // address they were told to pay into the TXID field. Compare with
  // both sides prefix-stripped and lowercased so "0xAbC..." still
  // matches the address "0xabc...".
  const address = stripHexPrefix((method.address ?? "").trim()).toLowerCase();
  if (address && stripHexPrefix(value).toLowerCase() === address) {
    return "That is the payment address, not your transaction hash.";
  }
  const label = method.verification_label?.trim() || "transaction hash / TXID";
  const format = txidFormatFor(method);
  if (format === "hex64") {
    if (!HEX64_RE.test(stripHexPrefix(value)))
      return `Enter the ${label} from your payment (64 characters, 0-9 and a-f).`;
  } else if (format === "solana") {
    if (value.length < 64 || value.length > 88 || !BASE58_RE.test(value))
      return `Enter the ${label} from your payment (a Solana signature, 64-88 characters).`;
  } else if (!GENERIC_RE.test(value)) {
    return `Enter the ${label} from your payment (32-128 characters, letters and numbers).`;
  }
  return null;
}

/**
 * How a placed order's payment stands, for confirmation copy (FIXES.md
 * fix 2). An order cannot be submitted until its payment verification
 * has been provided (the TXID for crypto, the payment screenshot for
 * Venmo / Cash App / Zelle / PayPal), so once either is on the order the
 * payment counts as "submitted" and no buyer-facing surface may ask for
 * it again. "due_later" is the request-payment-later waiver, the only
 * state where payment is still to come; "unpaid" is a method that
 * collects nothing at submit, where payment genuinely remains open.
 */
export type PaymentStanding = "confirmed" | "submitted" | "due_later" | "unpaid";

/**
 * Statuses at or beyond "Paid" in the workflow: once the seller has
 * marked an order Paid, every later working/shipped/completed state
 * also means the payment was accepted. ("return_received" /
 * "return_refunded" are deliberately absent: a returned order's
 * payment is being unwound, not confirmed.)
 */
const PAID_OR_BEYOND: ReadonlySet<string> = new Set([
  "paid",
  "ordered_from_vendor",
  "in_production",
  "packing",
  "partially_shipped",
  "ready_for_pickup",
  "shipped",
  "direct_vendor_shipped",
  "done",
]);

export function paymentStanding(opts: {
  verification?: string | null;
  proofSubmitted?: boolean;
  paymentDue?: boolean;
  /**
   * The order's workflow status, when the caller has one (order
   * views, not the just-placed confirmation). A status of Paid or
   * beyond means the seller has confirmed the payment, which
   * supersedes the "submitted, awaiting confirmation" reading
   * (FIXES-ROUND-2 F2).
   */
  status?: string | null;
}): PaymentStanding {
  if (opts.status && PAID_OR_BEYOND.has(opts.status)) return "confirmed";
  if (opts.paymentDue) return "due_later";
  if (opts.verification?.trim() || opts.proofSubmitted) return "submitted";
  return "unpaid";
}
