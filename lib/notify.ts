import {
  couponDisplayCodes,
  formatMoney,
  formatOrderNumber,
  type OrderEditChange,
  type PaymentMethod,
  type Submission,
  type SubmissionStatus,
} from "./types";
import { describeEditChange } from "./order-edit";

/**
 * Order notifications. All channels are env/setting driven and no-op cleanly
 * when unconfigured, so local dev and unconfigured deploys never fail.
 *
 * Seller email (Resend-compatible HTTP API):
 *   RESEND_API_KEY, NOTIFY_EMAIL_TO (fallback inbox), NOTIFY_EMAIL_FROM
 *   The seller's own account email is used first when known.
 * Buyer confirmation email: sent via Resend when the buyer's contact looks
 *   like an email address.
 * Telegram (Bot API):
 *   TELEGRAM_BOT_TOKEN + the seller's profiles.telegram_chat_id when set,
 *   otherwise the global TELEGRAM_CHAT_ID fallback.
 */

interface NotifyPayload {
  formTitle: string;
  formSlug: string;
  submission: Submission;
  itemLines: string[];
  /** The structured payment method the buyer chose, when the form uses them. */
  paymentMethod?: PaymentMethod | null;
  sellerEmail?: string | null;
  sellerTelegramChatId?: string | null;
  /** Settings > Confirmation Email (builder rebuild): false suppresses the buyer confirmation email. Absent = sent. */
  buyerConfirmationEmail?: boolean;
  /** False suppresses BOTH seller channels (email + Telegram). Absent = sent, as before. */
  sellerNotify?: boolean;
}

function paymentLines(payload: NotifyPayload): string[] {
  const m = payload.paymentMethod;
  if (!m) return [];
  if (payload.submission.payment_due) {
    return [
      "",
      `Payment will be requested later for your ${m.label} payment of ${formatMoney(payload.submission.total_cents)}. The seller will reach out when it is time to pay.`,
    ];
  }
  // Fix 2 (FIXES.md): the order could not be submitted until its
  // payment verification was provided (TXID for crypto, payment
  // screenshot for Venmo / Cash App / Zelle / PayPal), so when either
  // is on the submission the payment is already made. The email
  // acknowledges it as a record; it never re-asks for it.
  const verification = payload.submission.payment_verification?.trim();
  if (verification || payload.submission.payment_proof_url) {
    const lines = [
      "",
      `Payment submitted with your order (${m.label}${m.network ? `, ${m.network}` : ""}).`,
    ];
    if (verification) {
      lines.push(
        `${m.verification_label?.trim() || "Transaction hash / TXID"} on record: ${verification}`,
      );
    }
    if (payload.submission.payment_proof_url) {
      lines.push("Your payment screenshot is attached to your order.");
    }
    return lines;
  }
  const lines = [
    "",
    `Pay with ${m.label}${m.network ? ` (${m.network})` : ""}:`,
    `Address: ${m.address}`,
    `Amount to pay: ${formatMoney(payload.submission.total_cents)}`,
  ];
  if (payload.submission.payment_verification) {
    lines.push(
      `${m.verification_label?.trim() || "Verification"}: ${payload.submission.payment_verification}`,
    );
  }
  return lines;
}

function orderText(payload: NotifyPayload): string {
  const { formTitle, submission, itemLines } = payload;
  const lines = [
    `New order on "${formTitle}"`,
    ...(submission.order_number
      ? [`Order number: ${formatOrderNumber(submission.order_number)}`]
      : []),
    `Buyer: ${submission.buyer_name} (${submission.buyer_contact})`,
    ...(submission.buyer_username ? [`Username: @${submission.buyer_username}`] : []),
    ...itemLines,
    `Total: ${formatMoney(submission.total_cents)}`,
  ];
  const couponCodes = couponDisplayCodes(submission);
  if (couponCodes.length) lines.push(`Coupon: ${couponCodes.join(", ")}`);
  if (submission.promo_summary) lines.push(`Promos: ${submission.promo_summary}`);
  if (submission.shipping_name)
    lines.push(`Shipping: ${submission.shipping_name} (${formatMoney(submission.shipping_cents)})`);
  if (submission.payment_method) {
    lines.push(`Payment method: ${submission.payment_method}`);
    if (submission.payment_verification)
      lines.push(`Payment verification: ${submission.payment_verification}`);
  }
  if ((submission.payment_adjustment_cents ?? 0) !== 0) {
    const adj = submission.payment_adjustment_cents;
    lines.push(
      `Payment adjustment: ${adj > 0 ? "+" : "-"}${formatMoney(Math.abs(adj))} (included in the total)`,
    );
  }
  if (submission.payment_due) {
    lines.push("Payment due: nothing collected with the order yet.");
  }
  if (submission.buyer_notes) lines.push(`Notes: ${submission.buyer_notes}`);
  return lines.join("\n");
}

async function resendSend(to: string, subject: string, text: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return;
  const from = process.env.NOTIFY_EMAIL_FROM ?? "BoothForm <onboarding@resend.dev>";
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
  } catch (err) {
    console.error("notify: email failed", err);
  }
}

async function telegramSend(chatId: string, text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
  } catch (err) {
    console.error("notify: telegram failed", err);
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whether a buyer contact string is an email address we can mail. */
export function looksLikeEmail(contact: string | null | undefined): boolean {
  return Boolean(contact && EMAIL_RE.test(contact.trim()));
}

export async function notifyNewSubmission(payload: NotifyPayload): Promise<void> {
  const jobs: Promise<void>[] = [];
  const text = orderText(payload);

  const sellerInbox = payload.sellerEmail ?? process.env.NOTIFY_EMAIL_TO;
  if (payload.sellerNotify !== false && sellerInbox) {
    jobs.push(
      resendSend(
        sellerInbox,
        `New order: ${payload.formTitle} (${formatMoney(payload.submission.total_cents)})`,
        text,
      ),
    );
  }

  const chatId = payload.sellerTelegramChatId ?? process.env.TELEGRAM_CHAT_ID;
  if (payload.sellerNotify !== false && chatId) jobs.push(telegramSend(chatId, text));

  // Buyer confirmation, only when the contact is an email address. Includes
  // the order number and, when a structured payment method was chosen, the
  // payment details. The framing follows what was collected at submit
  // (FIXES.md fix 2): verification or proof on the order means payment is
  // already made, so the email acknowledges it and calls the total
  // "Total", never "Total due"; the payable-from details and the
  // "Send your payment" closing remain only for a method that collected
  // nothing at submit, where payment genuinely remains open. The
  // payment_due branch stays the only payment-still-to-come copy.
  if (payload.buyerConfirmationEmail !== false && EMAIL_RE.test(payload.submission.buyer_contact)) {
    const paymentSubmitted =
      !payload.submission.payment_due &&
      Boolean(
        payload.submission.payment_verification?.trim() ||
          payload.submission.payment_proof_url,
      );
    // Buyer self-service links (P1-12): the reference confirmation
    // buttons, as labeled links in this plain-text email. "View My
    // Purchases" always; "Pay & Upload Proof" only when payment is
    // actually outstanding (payment_due) - an order whose payment was
    // submitted with it never gets a pay link, per Fix 2's rule that
    // the email never re-asks for a payment already made; "Edit Your
    // Order" while the order is new (it always is at confirmation).
    // The links land behind the login and return the buyer to the
    // purchase afterwards; a guest who signs up with this same email
    // finds the order claimed (lib/purchases.ts). No links at all when
    // the app URL is not configured.
    const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
    const detailUrl = appUrl
      ? `${appUrl}/dashboard/purchases/${payload.submission.id}`
      : null;
    const accountLines = detailUrl
      ? [
          "",
          "Manage this order from your account:",
          `View My Purchases: ${appUrl}/dashboard/purchases`,
          ...(payload.submission.payment_due
            ? [`Pay & Upload Proof: ${detailUrl}`]
            : []),
          `Edit Your Order: ${detailUrl}`,
        ]
      : [];
    const buyerText = [
      `Thanks for your order on "${payload.formTitle}".`,
      ...(payload.submission.order_number
        ? [`Your order number is ${formatOrderNumber(payload.submission.order_number)}.`]
        : []),
      "",
      ...payload.itemLines,
      ...(payload.submission.shipping_name
        ? [`Shipping: ${payload.submission.shipping_name} (${formatMoney(payload.submission.shipping_cents)})`]
        : []),
      ...(payload.submission.discount_cents > 0
        ? [`Discounts: -${formatMoney(payload.submission.discount_cents)}`]
        : []),
      paymentSubmitted
        ? `Total: ${formatMoney(payload.submission.total_cents)}`
        : `Total due: ${formatMoney(payload.submission.total_cents)}`,
      ...paymentLines(payload),
      "",
      payload.submission.payment_due
        ? "No payment is due yet: the seller will request it later."
        : paymentSubmitted
          ? "The seller will confirm your payment shortly and follow up with delivery details."
          : payload.paymentMethod
            ? "Send your payment using the details above, and keep your order number handy."
            : "The seller will reach out with payment and delivery details.",
      ...accountLines,
    ].join("\n");
    jobs.push(
      resendSend(
        payload.submission.buyer_contact,
        payload.submission.order_number
          ? `Order confirmed ${formatOrderNumber(payload.submission.order_number)}: ${payload.formTitle}`
          : `Order confirmed: ${payload.formTitle}`,
        buyerText,
      ),
    );
  }

  await Promise.allSettled(jobs);
}

function trackingLines(submission: Submission): string[] {
  const numbers = (submission.tracking_number ?? "")
    .split("\n")
    .map((n) => n.trim())
    .filter(Boolean);
  if (numbers.length === 0) return [];
  return [
    numbers.length === 1 ? `Tracking number: ${numbers[0]}` : "Tracking numbers:",
    ...(numbers.length === 1 ? [] : numbers.map((n) => `- ${n}`)),
  ];
}

/**
 * Item 18 / P0-4: buyer emails on seller status changes. Only the
 * buyer-meaningful transitions send mail - payment confirmed (paid), the
 * shipped family (shipped / partially_shipped / direct_vendor_shipped,
 * including tracking numbers when the seller has added them), ready for
 * pickup, and completed (done). Internal workflow states (on hold, ordered
 * from vendor, in production, packing, returns, cancelled) send nothing.
 * No-ops when email is unconfigured or the buyer's contact is not an email.
 * Seller notes are never included.
 */
export async function notifyStatusChange(payload: {
  formTitle: string;
  submission: Submission;
  status: SubmissionStatus;
}): Promise<void> {
  const { formTitle, submission, status } = payload;
  if (!EMAIL_RE.test(submission.buyer_contact)) return;
  const num = submission.order_number
    ? formatOrderNumber(submission.order_number)
    : "order";
  let subject: string;
  let text: string;
  if (status === "paid") {
    subject = `Payment confirmed for order ${num}: ${formTitle}`;
    text = [
      `Good news: your payment for order ${num} on "${formTitle}" has been confirmed.`,
      "",
      `Total: ${formatMoney(submission.total_cents)}`,
      "",
      "The seller will follow up with delivery details.",
    ].join("\n");
  } else if (
    status === "shipped" ||
    status === "partially_shipped" ||
    status === "direct_vendor_shipped"
  ) {
    subject = `Your order ${num} has shipped: ${formTitle}`;
    text = [
      status === "partially_shipped"
        ? `Part of your order ${num} from "${formTitle}" has shipped.`
        : `Your order ${num} from "${formTitle}" has shipped.`,
      "",
      ...(submission.shipping_name ? [`Shipping: ${submission.shipping_name}`] : []),
      ...trackingLines(submission),
      "",
      "Watch for it soon, and reach out to the seller with any questions.",
    ].join("\n");
  } else if (status === "ready_for_pickup") {
    subject = `Your order ${num} is ready for pickup: ${formTitle}`;
    text = [
      `Your order ${num} from "${formTitle}" is ready for pickup.`,
      "",
      `Total: ${formatMoney(submission.total_cents)}`,
      "",
      "Reach out to the seller if you need to arrange a different time.",
    ].join("\n");
  } else if (status === "done") {
    subject = `Your order ${num} is complete: ${formTitle}`;
    text = [
      `Your order ${num} from "${formTitle}" is now complete.`,
      "",
      `Total: ${formatMoney(submission.total_cents)}`,
      "",
      "Thanks for your order. Reach out to the seller with any questions.",
    ].join("\n");
  } else {
    return;
  }
  await resendSend(submission.buyer_contact, subject, text);
}

/**
 * P0-4: buyer email when the seller adds tracking to an order whose status
 * does not change (it already shipped, or is complete). Mirrors the reference product's
 * "Tracking added" event. No-ops under the same conditions as above.
 */
export async function notifyTrackingAdded(payload: {
  formTitle: string;
  submission: Submission;
}): Promise<void> {
  const { formTitle, submission } = payload;
  if (!EMAIL_RE.test(submission.buyer_contact)) return;
  const lines = trackingLines(submission);
  if (lines.length === 0) return;
  const num = submission.order_number
    ? formatOrderNumber(submission.order_number)
    : "order";
  const text = [
    `Tracking has been added to your order ${num} from "${formTitle}".`,
    "",
    ...lines,
    "",
    "Reach out to the seller with any questions.",
  ].join("\n");
  await resendSend(
    submission.buyer_contact,
    `Tracking for your order ${num}: ${formTitle}`,
    text,
  );
}

/**
 * P1-11 (Edit Order): buyer email for a seller edit, sent ONLY when
 * the seller checked "email buyer about this change" on the save
 * (default off). A plain summary: what changed, the updated items, and
 * the new total. Seller notes and the seller's identity never appear
 * in it. No-ops when the buyer's contact is not an email address, like
 * every other buyer email here.
 */
export async function notifyOrderEdited(payload: {
  formTitle: string;
  submission: Submission;
  changes: OrderEditChange[];
  itemLines: string[];
}): Promise<void> {
  const { formTitle, submission, changes, itemLines } = payload;
  if (!EMAIL_RE.test(submission.buyer_contact)) return;
  if (changes.length === 0) return;
  const num = submission.order_number
    ? formatOrderNumber(submission.order_number)
    : "order";
  const text = [
    `The seller updated your order ${num} from "${formTitle}".`,
    "",
    "What changed:",
    ...changes.map((c) => `- ${describeEditChange(c)}`),
    "",
    "Your updated order:",
    ...itemLines,
    `Total: ${formatMoney(submission.total_cents)}`,
    "",
    "Reach out to the seller with any questions.",
  ].join("\n");
  await resendSend(
    submission.buyer_contact,
    `Your order ${num} was updated: ${formTitle}`,
    text,
  );
}

/**
 * P1-12: seller email for a BUYER edit (Edit Your Order). Unlike the
 * seller-edit email above, this one is not opt-in: a buyer changing
 * their own order always tells the seller, because the seller is the
 * one who has to fulfil the changed order. Mirrors notifyOrderEdited's
 * shape (changes, updated items, new total), addressed the other way.
 * No-ops when no seller inbox is resolvable (profile email, then the
 * NOTIFY_EMAIL_TO fallback), like notifyNewSubmission's seller email.
 */
export async function notifyBuyerEdit(payload: {
  formTitle: string;
  submission: Submission;
  changes: OrderEditChange[];
  itemLines: string[];
  sellerEmail?: string | null;
}): Promise<void> {
  const { formTitle, submission, changes, itemLines } = payload;
  if (changes.length === 0) return;
  const inbox = payload.sellerEmail ?? process.env.NOTIFY_EMAIL_TO;
  if (!inbox) return;
  const num = submission.order_number
    ? formatOrderNumber(submission.order_number)
    : "order";
  const text = [
    `${submission.buyer_name} updated their order ${num} on "${formTitle}".`,
    "",
    "What changed:",
    ...changes.map((c) => `- ${describeEditChange(c)}`),
    "",
    "The updated order:",
    ...itemLines,
    `Total: ${formatMoney(submission.total_cents)}`,
  ].join("\n");
  await resendSend(inbox, `Buyer updated order ${num}: ${formTitle}`, text);
}

/**
 * P1-12: seller email when a buyer attaches their payment after the
 * fact (Pay & Upload Proof on a payment_due order). Says what arrived
 * (screenshot and/or verification value) so the seller can confirm it
 * against the payment method. No-ops under the same inbox rule as
 * notifyBuyerEdit.
 */
export async function notifyPaymentAttached(payload: {
  formTitle: string;
  submission: Submission;
  sellerEmail?: string | null;
}): Promise<void> {
  const { formTitle, submission } = payload;
  const inbox = payload.sellerEmail ?? process.env.NOTIFY_EMAIL_TO;
  if (!inbox) return;
  const num = submission.order_number
    ? formatOrderNumber(submission.order_number)
    : "order";
  const attached: string[] = [];
  if (submission.payment_proof_url) attached.push("a payment screenshot");
  if (submission.payment_verification?.trim()) {
    attached.push(`verification: ${submission.payment_verification.trim()}`);
  }
  if (attached.length === 0) return;
  const text = [
    `${submission.buyer_name} added their payment for order ${num} on "${formTitle}".`,
    "",
    `Attached: ${attached.join(" and ")}`,
    ...(submission.payment_method
      ? [`Payment method: ${submission.payment_method}`]
      : []),
    `Total: ${formatMoney(submission.total_cents)}`,
    "",
    "Confirm it against the payment method, then mark the order paid.",
  ].join("\n");
  await resendSend(inbox, `Payment added for order ${num}: ${formTitle}`, text);
}
