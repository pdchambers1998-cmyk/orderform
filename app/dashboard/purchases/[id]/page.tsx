import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { paymentStanding } from "@/lib/payment-verification";
import { describeEditChange, parseEditHistory } from "@/lib/order-edit";
import { buyerCanEditOrder, buyerStatusLabel } from "@/lib/purchases";
import { loadClaimedPurchase } from "@/lib/purchases-server";
import {
  formatMoney,
  formatOrderNumber,
  methodConfirmation,
  type PaymentMethod,
  type ShippingOption,
} from "@/lib/types";
import { BuyerOrderEditor, PurchasePayment } from "@/components/purchase-actions";

export const dynamic = "force-dynamic";

// The checkout address record's fields, in display order (the same
// keys the renderers write; labels mirror components/PublicOrderForm).
const ADDRESS_FIELD_LABELS: [string, string][] = [
  ["name", "Full name"],
  ["line1", "Street address"],
  ["line2", "Apt / suite"],
  ["city", "City"],
  ["state", "State / region"],
  ["postal", "ZIP / postal code"],
  ["country", "Country"],
];

const STANDING_COPY: Record<string, string> = {
  confirmed: "Payment confirmed by the seller.",
  submitted: "Payment submitted. The seller will confirm it shortly.",
  due_later: "Payment not sent yet.",
  unpaid: "Payment is still to be made with the seller.",
};

/**
 * Purchase detail (P1-12): the buyer's view of one order. Shows line
 * items, the full totals breakdown, the shipping address, the payment
 * method and its standing (the shared paymentStanding helper from
 * lib/payment-verification.ts - the same computation the seller side
 * and the confirmation email use), tracking, and the order's update
 * history. The seller's private notes are NEVER rendered here. Buyer
 * actions live on this page: Pay & Upload Proof while payment is due,
 * Edit Your Order while the order is still Received. Access is the
 * claim rule only (lib/purchases-server.ts); an order that is not
 * yours 404s exactly like one that does not exist.
 */
export default async function PurchaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await getServerSupabase();
  if (!supabase) {
    return (
      <p className="text-sm text-neutral-600">
        Supabase is not configured, so this purchase cannot be loaded.
      </p>
    );
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/dashboard/purchases/${id}`);

  const admin = getAdminSupabase();
  if (!admin) {
    return (
      <p className="text-sm text-neutral-600">
        This purchase is unavailable right now.
      </p>
    );
  }

  const claimed = await loadClaimedPurchase(
    admin,
    { id: user.id, email: user.email ?? null },
    id,
  );
  if (!claimed) notFound();
  const { submission: s, form, sellerLabel } = claimed;

  // The order's payment method, resolved by label against the form's
  // payment_instructions block (the submit route's own resolution).
  let method: PaymentMethod | null = null;
  const label = s.payment_method?.trim().toLowerCase();
  if (label) {
    const paymentBlock = form.blocks.find(
      (b) => b.type === "payment_instructions",
    );
    method =
      (paymentBlock?.methods ?? []).find(
        (m) => m.label.trim().toLowerCase() === label,
      ) ?? null;
  }
  const confirmationKind = method ? methodConfirmation(method) : null;

  const standing = paymentStanding({
    verification: s.payment_verification,
    proofSubmitted: Boolean(s.payment_proof_url),
    paymentDue: s.payment_due,
    status: s.status,
  });

  // The payment-proofs bucket is private; hand the buyer a short-lived
  // signed link to their own proof, like the seller order page does.
  let proofUrl: string | null = null;
  if (s.payment_proof_url) {
    const { data } = await admin.storage
      .from("payment-proofs")
      .createSignedUrl(s.payment_proof_url, 3600);
    proofUrl = data?.signedUrl ?? null;
  }

  const { data: shippingRows } = await admin
    .from("shipping_options")
    .select("*")
    .eq("form_id", form.id)
    .order("sort_order", { ascending: true });
  const shippingOptions = ((shippingRows ?? []) as ShippingOption[])
    .filter((o) => o.is_active || o.id === s.shipping_option_id)
    .map((o) => ({ id: o.id, name: o.name, price_cents: o.price_cents }));

  const history = parseEditHistory(s.edit_history);
  const editable = buyerCanEditOrder(s) && form.settings?.buyer_edits !== false;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/dashboard/purchases"
          className="text-sm font-semibold text-neutral-600 underline"
        >
          Back to My Purchases
        </Link>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-2xl font-bold tracking-tight">
            {s.order_number ? formatOrderNumber(s.order_number) : "Order"}
          </h1>
          <span className="rounded-full bg-neutral-900 px-2.5 py-0.5 text-xs font-semibold text-white">
            {buyerStatusLabel(s.status)}
          </span>
        </div>
        <p className="mt-1 text-sm text-neutral-600">
          {`Placed as ${s.buyer_name}`}
          {s.buyer_contact ? ` · ${s.buyer_contact}` : ""} · {form.title} ·
          Sold by {sellerLabel} ·{" "}
          {new Date(s.created_at).toLocaleString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })}
        </p>
        {s.tracking_number && (
          <p className="mt-1 whitespace-pre-line text-sm text-neutral-700">
            Tracking number:{" "}
            <span className="font-mono font-semibold">{s.tracking_number}</span>
          </p>
        )}
      </div>

      <section className="rounded-2xl border border-black/10 bg-white p-5">
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-neutral-500">
          Items
        </h2>
        <ul className="divide-y divide-black/5">
          {(s.items ?? []).map((item) => (
            <li key={item.id} className="flex items-baseline gap-3 py-2 text-sm">
              <span className="flex-1">
                {item.quantity} x {item.product_name}
                {item.variant_name ? ` (${item.variant_name})` : ""}
              </span>
              <span className="font-semibold">
                {formatMoney(item.line_total_cents)}
              </span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-black/10 pt-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-neutral-600">Subtotal</dt>
            <dd>{formatMoney(s.subtotal_cents)}</dd>
          </div>
          {s.discount_cents > 0 && (
            <div className="flex justify-between">
              <dt className="text-neutral-600">
                Discounts
                {s.sale_name ? ` (incl. ${s.sale_name})` : ""}
                {s.coupon_codes && s.coupon_codes.length > 0
                  ? ` (${s.coupon_codes.join(", ")})`
                  : ""}
              </dt>
              <dd>-{formatMoney(s.discount_cents)}</dd>
            </div>
          )}
          {s.payment_adjustment_cents !== 0 && (
            <div className="flex justify-between">
              <dt className="text-neutral-600">
                {s.payment_adjustment_cents > 0
                  ? "Payment fee"
                  : "Payment discount"}
              </dt>
              <dd>
                {s.payment_adjustment_cents > 0 ? "+" : "-"}
                {formatMoney(Math.abs(s.payment_adjustment_cents))}
              </dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-neutral-600">
              Shipping{s.shipping_name ? ` (${s.shipping_name})` : ""}
            </dt>
            <dd>{formatMoney(s.shipping_cents)}</dd>
          </div>
          <div className="flex justify-between border-t border-black/10 pt-2 text-base font-bold">
            <dt>Total</dt>
            <dd>{formatMoney(s.total_cents)}</dd>
          </div>
        </dl>
      </section>

      {s.address && ADDRESS_FIELD_LABELS.some(([k]) => s.address?.[k]) && (
        <section className="rounded-2xl border border-black/10 bg-white p-5">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-neutral-500">
            Shipping address
          </h2>
          <p className="whitespace-pre-line text-sm text-neutral-800">
            {ADDRESS_FIELD_LABELS.map(([k]) => s.address?.[k])
              .filter(Boolean)
              .join("\n")}
          </p>
        </section>
      )}

      <section className="rounded-2xl border border-black/10 bg-white p-5">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-neutral-500">
          Payment
        </h2>
        {s.payment_method && (
          <p className="text-sm text-neutral-700">
            Method: <span className="font-semibold">{s.payment_method}</span>
            {method?.network ? ` (${method.network})` : ""}
          </p>
        )}
        <p className="mt-1 text-sm text-neutral-700">
          {STANDING_COPY[standing]}
        </p>
        {s.payment_verification?.trim() && (
          <p className="mt-1 break-all font-mono text-xs text-neutral-500">
            {s.payment_verification.trim()}
          </p>
        )}
        {proofUrl && (
          <p className="mt-1 text-sm">
            <a
              href={proofUrl}
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline"
            >
              View your payment screenshot
            </a>
          </p>
        )}
        {s.payment_due && (
          <div className="mt-4 border-t border-black/10 pt-4">
            <h3 className="mb-3 text-sm font-bold">Pay &amp; upload proof</h3>
            <PurchasePayment
              submissionId={s.id}
              slug={form.slug}
              methodLabel={method?.label ?? s.payment_method}
              methodConfirmation={confirmationKind}
              methodAddress={method?.address ?? null}
              methodInstructions={method?.instructions ?? null}
            />
          </div>
        )}
      </section>

      {editable && (
        <section className="rounded-2xl border border-black/10 bg-white p-5">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-neutral-500">
            Change this order
          </h2>
          <BuyerOrderEditor
            submissionId={s.id}
            items={s.items ?? []}
            buyerName={s.buyer_name}
            buyerContact={s.buyer_contact}
            address={s.address}
            shippingOptions={shippingOptions}
            shippingOptionId={s.shipping_option_id}
          />
        </section>
      )}

      {history.length > 0 && (
        <section className="rounded-2xl border border-black/10 bg-white p-5">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-neutral-500">
            Order updates
          </h2>
          <ul className="space-y-3">
            {history.map((entry, i) => (
              <li key={i} className="text-sm">
                <p className="font-semibold">
                  {entry.actor_kind === "buyer" ? "You" : "Seller"} ·{" "}
                  {new Date(entry.at).toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </p>
                <ul className="mt-1 list-disc pl-5 text-neutral-700">
                  {entry.changes.map((c, j) => (
                    <li key={j}>{describeEditChange(c)}</li>
                  ))}
                </ul>
                <p className="mt-1 text-neutral-600">
                  Total: {formatMoney(entry.total_before_cents)} →{" "}
                  {formatMoney(entry.total_after_cents)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
