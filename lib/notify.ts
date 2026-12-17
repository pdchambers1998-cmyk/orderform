import { formatMoney, type Submission } from "./types";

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
  sellerEmail?: string | null;
  sellerTelegramChatId?: string | null;
}

function orderText({ formTitle, submission, itemLines }: NotifyPayload): string {
  const lines = [
    `New order on "${formTitle}"`,
    `Buyer: ${submission.buyer_name} (${submission.buyer_contact})`,
    ...itemLines,
    `Total: ${formatMoney(submission.total_cents)}`,
  ];
  if (submission.coupon_code) lines.push(`Coupon: ${submission.coupon_code}`);
  if (submission.promo_summary) lines.push(`Promos: ${submission.promo_summary}`);
  if (submission.shipping_name)
    lines.push(`Shipping: ${submission.shipping_name} (${formatMoney(submission.shipping_cents)})`);
  if (submission.buyer_notes) lines.push(`Notes: ${submission.buyer_notes}`);
  return lines.join("\n");
}

async function resendSend(to: string, subject: string, text: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return;
  const from = process.env.NOTIFY_EMAIL_FROM ?? "OrderForm <onboarding@resend.dev>";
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

export async function notifyNewSubmission(payload: NotifyPayload): Promise<void> {
  const jobs: Promise<void>[] = [];
  const text = orderText(payload);

  const sellerInbox = payload.sellerEmail ?? process.env.NOTIFY_EMAIL_TO;
  if (sellerInbox) {
    jobs.push(
      resendSend(
        sellerInbox,
        `New order: ${payload.formTitle} (${formatMoney(payload.submission.total_cents)})`,
        text,
      ),
    );
  }

  const chatId = payload.sellerTelegramChatId ?? process.env.TELEGRAM_CHAT_ID;
  if (chatId) jobs.push(telegramSend(chatId, text));

  // Buyer confirmation, only when the contact is an email address.
  if (EMAIL_RE.test(payload.submission.buyer_contact)) {
    const buyerText = [
      `Thanks for your order on "${payload.formTitle}".`,
      "",
      ...payload.itemLines,
      ...(payload.submission.shipping_name
        ? [`Shipping: ${payload.submission.shipping_name} (${formatMoney(payload.submission.shipping_cents)})`]
        : []),
      ...(payload.submission.discount_cents > 0
        ? [`Discounts: -${formatMoney(payload.submission.discount_cents)}`]
        : []),
      `Total due: ${formatMoney(payload.submission.total_cents)}`,
      "",
      "The seller will reach out with payment and delivery details.",
    ].join("\n");
    jobs.push(
      resendSend(
        payload.submission.buyer_contact,
        `Order confirmed: ${payload.formTitle}`,
        buyerText,
      ),
    );
  }

  await Promise.allSettled(jobs);
}
