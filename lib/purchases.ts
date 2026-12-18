import {
  SUBMISSION_STATUS_LABELS,
  type PaymentMethod,
  type Submission,
  type SubmissionStatus,
} from "./types";
import {
  normalizePaymentVerification,
  validatePaymentVerification,
} from "./payment-verification";

/**
 * Buyer self-service decisions (P1-12, BACKEND-PARITY.md item 12).
 * Everything here is pure: the claim rule, the buyer edit gate, the
 * pay-later attach validation, buyer-facing status labels, and the
 * post-login redirect guard. The DB-touching halves live in
 * lib/purchases-server.ts (reads) and the /api/purchases routes
 * (writes), and both sides call these functions so the rule exists in
 * exactly one place.
 *
 * THE CLAIM RULE. One unified account buys and sells (Peyton's
 * decision, 2026-12-18: no separate buyer/seller logins). An order
 * belongs to an account when EITHER:
 *   1. it was stamped at submit: submissions.user_id = the account id
 *      (the buyer was signed in when they checked out), OR
 *   2. the email claim: the order's buyer contact (the customer_info
 *      contact recorded on the order) IS an email address and equals
 *      the account's verified account email, compared trimmed and
 *      case-insensitively.
 * Rule 2 is what lets a guest order placed before signup appear in My
 * Purchases the moment the buyer creates an account with the same
 * email. Contacts that are not email addresses (a Telegram handle, a
 * phone number) NEVER auto-claim: there is nothing verified to match
 * them against, so a phone/username-only order stays seller-side only
 * until a signed-in checkout stamps it.
 */

// Same shape as lib/notify.ts's EMAIL_RE (kept local so this lib stays
// dependency-light for the compiled-lib tests).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whether a buyer contact string is an email address. */
export function contactIsEmail(contact: string | null | undefined): boolean {
  return Boolean(contact && EMAIL_RE.test(contact.trim()));
}

/** The account an order may belong to: its auth id + account email. */
export interface PurchaseAccount {
  id: string;
  email: string | null;
}

/** The order fields the claim rule reads (a full Submission works). */
export type ClaimableOrder = Pick<Submission, "buyer_contact"> &
  Partial<Pick<Submission, "user_id">>;

/** True when this order belongs to this account, per the claim rule. */
export function purchaseBelongsToAccount(
  order: ClaimableOrder,
  account: PurchaseAccount,
): boolean {
  if (order.user_id && account.id && order.user_id === account.id) return true;
  const accountEmail = (account.email ?? "").trim().toLowerCase();
  if (!accountEmail) return false;
  const contact = (order.buyer_contact ?? "").trim();
  if (!contactIsEmail(contact)) return false;
  return contact.toLowerCase() === accountEmail;
}

/**
 * Buyer editing closes the moment an order leaves "Received" (new):
 * once the seller has started working it (or it has been cancelled),
 * the purchase detail is read-only for the buyer. Seller editing
 * (P1-11) has no such gate; this one is buyer-only.
 */
export function buyerCanEditOrder(
  order: Pick<Submission, "status">,
): boolean {
  return order.status === "new";
}

/**
 * Buyer-friendly status labels: the canonical SUBMISSION_STATUS_LABELS
 * with the internal-workflow states phrased the way a buyer would say
 * them. Anything not overridden reads exactly as the seller sees it.
 */
export const BUYER_STATUS_LABELS: Record<SubmissionStatus, string> = {
  ...SUBMISSION_STATUS_LABELS,
  ordered_from_vendor: "In progress",
  in_production: "In progress",
  packing: "Getting ready to ship",
};

/** The buyer-facing label for an order status. */
export function buyerStatusLabel(status: SubmissionStatus): string {
  return BUYER_STATUS_LABELS[status] ?? SUBMISSION_STATUS_LABELS[status] ?? status;
}

// ------------------------------------------------------- pay & upload proof
export interface PaymentAttachInput {
  /** Storage path minted by /api/upload-proof for this form, if any. */
  proofPath?: string | null;
  /** The buyer's TXID / verification value for the method, if any. */
  verification?: string | null;
}

export type PaymentAttachDecision =
  | {
      ok: true;
      /** The proof path to store (null = none supplied). */
      proofPath: string | null;
      /** The verification value to store, normalized (null = none). */
      verification: string | null;
    }
  | { ok: false; error: string };

/**
 * Validate a buyer's late payment attach (Pay & Upload Proof) for an
 * order placed under Request payment later. Reuses the submit path's
 * own validation (lib/payment-verification.ts): a TXID for a hash
 * method is format-checked and the seller's own payment address is
 * rejected as a TXID, exactly as at checkout. The proof path must be
 * one /api/upload-proof minted for THIS form (its <slug>/ prefix), so
 * a buyer cannot attach another form's file or an arbitrary string.
 * At least one of proof / verification is required.
 */
export function validatePaymentAttach(
  method: PaymentMethod | null,
  formSlug: string,
  input: PaymentAttachInput,
): PaymentAttachDecision {
  const proofPath = (input.proofPath ?? "").trim() || null;
  const verificationRaw = (input.verification ?? "").trim();
  if (proofPath && !proofPath.startsWith(`${formSlug}/`)) {
    return { ok: false, error: "That upload does not belong to this order. Upload it again." };
  }
  if (!proofPath && !verificationRaw) {
    return {
      ok: false,
      error: "Add a payment screenshot or your transaction ID so the seller can confirm your payment.",
    };
  }
  let verification: string | null = null;
  if (verificationRaw) {
    if (method) {
      const error = validatePaymentVerification(method, verificationRaw);
      if (error) return { ok: false, error };
      verification = normalizePaymentVerification(method, verificationRaw);
    } else {
      verification = verificationRaw;
    }
  }
  return { ok: true, proofPath, verification };
}

// ---------------------------------------------------------- login redirects
/**
 * The only paths a post-login `next` may point at: same-site absolute
 * paths (single leading slash, never protocol-relative). Anything else
 * falls back to the dashboard, so a crafted email link can never turn
 * the login page into an open redirect.
 */
export function safeNextPath(raw: string | null | undefined): string {
  const fallback = "/dashboard";
  if (!raw) return fallback;
  const value = raw.trim();
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (value.includes("\\")) return fallback;
  return value;
}
