import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import OrderDetailControls from "@/components/OrderDetailControls";
import OrderEditor from "@/components/OrderEditor";
import {
  agreementItemAnswerKey,
  couponDisplayLabel,
  formatMoney,
  formatOrderNumber,
  variantLowStock,
  variantStock,
  SUBMISSION_STATUS_LABELS,
  type BoothForm,
  type Product,
  type ShippingOption,
  type Submission,
} from "@/lib/types";
import {
  describeEditChange,
  describeSellerDiscount,
  parseEditHistory,
  parseOrderAdjustments,
} from "@/lib/order-edit";
import { FIELD_UPLOAD_BUCKET } from "@/lib/file-upload";
import { formatCalculationAnswer } from "@/lib/calculations";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ id: string; oid: string }>;
}) {
  const { id, oid } = await params;
  const supabase = await getServerSupabase();
  if (!supabase) return null;

  const { data: form } = await supabase.from("forms").select("*").eq("id", id).single();
  if (!form) notFound();
  const typedForm = form as BoothForm;

  const { data: sub } = await supabase
    .from("submissions")
    .select("*, items:submission_items(*)")
    .eq("id", oid)
    .eq("form_id", id)
    .single();
  if (!sub) notFound();
  const order = sub as Submission;

  // Variant LOW ALERT flags (P1-10): load the form's products so an item
  // whose variant sits at or below its alert threshold can be flagged
  // for the seller here. Display only; stock itself moved at submit.
  const { data: productRows } = await supabase
    .from("products")
    .select("*")
    .eq("form_id", id);
  const productsById = new Map(
    ((productRows ?? []) as Product[]).map((p) => [p.id, p]),
  );

  // Edit Order (P1-11): the form's shipping options for the editor,
  // plus the order's seller adjustments and edit history. Both jsonb
  // columns are absent until the order-edits migration runs; the
  // parsers return the empty shapes for missing/garbled values.
  const { data: shippingRows } = await supabase
    .from("shipping_options")
    .select("*")
    .eq("form_id", id);
  const shippingOptions = (shippingRows ?? []) as ShippingOption[];
  const adjustments = parseOrderAdjustments(order.adjustments);
  const editHistory = parseEditHistory(order.edit_history);
  const recordedCouponCodes =
    order.coupon_codes && order.coupon_codes.length
      ? order.coupon_codes
      : order.coupon_code
        ? [order.coupon_code]
        : [];

  // Payment proofs live in a private bucket: mint a short-lived signed URL.
  let proofUrl: string | null = null;
  if (order.payment_proof_url) {
    const admin = getAdminSupabase();
    if (admin) {
      const { data } = await admin.storage
        .from("payment-proofs")
        .createSignedUrl(order.payment_proof_url, 3600);
      proofUrl = data?.signedUrl ?? null;
    }
  }

  // File Upload answers (P1-9) are storage paths in the same private
  // bucket: mint a signed URL per uploaded file so the seller can open
  // them from the answers list below, exactly like the proof above.
  const fileUploadUrls = new Map<string, string>();
  {
    const uploadBlocks = typedForm.blocks.filter((b) => b.type === "file_upload");
    if (uploadBlocks.length > 0) {
      const admin = getAdminSupabase();
      if (admin) {
        for (const b of uploadBlocks) {
          const v = order.answers?.[b.id];
          if (typeof v !== "string" || !v) continue;
          const { data } = await admin.storage
            .from(FIELD_UPLOAD_BUCKET)
            .createSignedUrl(v, 3600);
          if (data?.signedUrl) fileUploadUrls.set(b.id, data.signedUrl);
        }
      }
    }
  }

  const fieldBlocks = typedForm.blocks.filter((b) => b.label);

  return (
    <div>
      <p className="text-sm">
        <Link href={`/dashboard/forms/${id}/submissions`} className="font-medium text-emerald-700 underline">
          ← All orders
        </Link>
      </p>
      <h1 className="mt-3 text-2xl font-bold">
        Order detail
        {order.order_number && (
          <span className="ml-3 align-middle text-lg font-bold text-neutral-500">
            {formatOrderNumber(order.order_number)}
          </span>
        )}
      </h1>
      <p className="text-sm text-neutral-500">
        {new Date(order.created_at).toLocaleString()} · Status:{" "}
        {SUBMISSION_STATUS_LABELS[order.status]} · Form: {typedForm.title}
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl bg-white p-5 shadow-sm">
          <h2 className="font-semibold">Items</h2>
          <ul className="mt-3 space-y-1 text-sm">
            {(order.items ?? []).map((item) => {
              const itemProduct = item.product_id ? productsById.get(item.product_id) : undefined;
              const itemVariant = item.variant_id
                ? itemProduct?.variants.find((v) => v.id === item.variant_id)
                : undefined;
              const lowAlert = itemVariant && variantLowStock(itemVariant) ? itemVariant : null;
              return (
                <li key={item.id}>
                  <div className="flex justify-between gap-4">
                    <span>
                      {item.quantity} × {item.product_name}
                      {item.variant_name ? ` (${item.variant_name})` : ""} at {formatMoney(item.unit_price_cents)}
                    </span>
                    <span>{formatMoney(item.line_total_cents)}</span>
                  </div>
                  {lowAlert && (
                    <p className="mt-0.5 text-xs font-medium text-amber-700">
                      ⚠ Low stock: {variantStock(lowAlert) ?? 0} left of {itemVariant!.name}{" "}
                      (alert at {lowAlert.low_stock_alert})
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <dl className="mt-4 space-y-1 border-t border-neutral-100 pt-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-neutral-500">Subtotal</dt>
              <dd>{formatMoney(order.subtotal_cents)}</dd>
            </div>
            {order.discount_cents > 0 && (
              <div className="flex justify-between">
                <dt className="text-neutral-500">
                  Discounts{couponDisplayLabel(order)}
                </dt>
                <dd>-{formatMoney(order.discount_cents)}</dd>
              </div>
            )}
            {order.sale_discount_cents > 0 && (
              <div className="flex justify-between">
                <dt className="text-neutral-500">
                  Sale{order.sale_name ? `: ${order.sale_name}` : ""}
                </dt>
                <dd>-{formatMoney(order.sale_discount_cents)}</dd>
              </div>
            )}
            {adjustments.seller_discount && adjustments.seller_discount.discount_cents > 0 && (
              <div className="flex justify-between">
                <dt className="text-neutral-500">
                  Seller discount ({describeSellerDiscount(adjustments.seller_discount)})
                </dt>
                <dd>-{formatMoney(adjustments.seller_discount.discount_cents)}</dd>
              </div>
            )}
            {adjustments.seller_coupon && adjustments.seller_coupon.discount_cents > 0 && (
              <div className="flex justify-between">
                <dt className="text-neutral-500">
                  Seller coupon: {adjustments.seller_coupon.code}
                </dt>
                <dd>-{formatMoney(adjustments.seller_coupon.discount_cents)}</dd>
              </div>
            )}
            {order.promo_summary && (
              <p className="text-xs text-neutral-500">{order.promo_summary}</p>
            )}
            <div className="flex justify-between">
              <dt className="text-neutral-500">Shipping{order.shipping_name ? `: ${order.shipping_name}` : ""}</dt>
              <dd>{formatMoney(order.shipping_cents)}</dd>
            </div>
            {(order.payment_adjustment_cents ?? 0) !== 0 && (
              <div className="flex justify-between">
                <dt className="text-neutral-500">
                  Payment adjustment{order.payment_method ? ` (${order.payment_method})` : ""}
                </dt>
                <dd>
                  {order.payment_adjustment_cents > 0 ? "+" : "-"}
                  {formatMoney(Math.abs(order.payment_adjustment_cents))}
                </dd>
              </div>
            )}
            <div className="flex justify-between border-t border-neutral-100 pt-2 font-bold">
              <dt>Total</dt>
              <dd>{formatMoney(order.total_cents)}</dd>
            </div>
          </dl>
        </section>

        <div className="space-y-6">
          <OrderDetailControls
            submissionId={order.id}
            initialStatus={order.status}
            initialTracking={order.tracking_number}
            initialNotes={order.seller_notes}
            autoMarkPaid={Boolean(
              typedForm.blocks.find((b) => b.type === "payment_proof")?.auto_mark_paid,
            )}
            hasProof={Boolean(order.payment_proof_url)}
          />

          <section className="rounded-xl bg-white p-5 shadow-sm">
            <h2 className="font-semibold">Buyer</h2>
            <p className="mt-2 text-sm">
              {order.buyer_name} ({order.buyer_contact})
            </p>
            {(order.buyer_first_name || order.buyer_last_name) && (
              <p className="mt-1 text-sm text-neutral-600">
                Name parts: {order.buyer_first_name ?? ""} {order.buyer_last_name ?? ""}
              </p>
            )}
            {order.buyer_username && (
              <p className="mt-1 text-sm text-neutral-600">Username: @{order.buyer_username}</p>
            )}
            {order.buyer_notes && <p className="mt-1 text-sm text-neutral-600">Notes: {order.buyer_notes}</p>}
            {fieldBlocks.length > 0 && (
              <dl className="mt-3 space-y-1 text-sm">
                {fieldBlocks.map((b) => {
                  const v = order.answers[b.id];
                  if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) return null;
                  if (b.type === "agreement") {
                    // Each item's consent was recorded separately;
                    // show the statements with their agreed state.
                    const items = b.agreement_items ?? [];
                    return (
                      <div key={b.id}>
                        <dt className="font-medium text-neutral-500">{b.label}:</dt>
                        <dd>
                          <ul className="mt-1 space-y-1">
                            {items.map((it) => {
                              const agreed =
                                order.answers[agreementItemAnswerKey(b.id, it.id)] === "yes";
                              return (
                                <li key={it.id} className="flex gap-2">
                                  <span aria-hidden="true">{agreed ? "✓" : "✗"}</span>
                                  <span className={agreed ? "" : "text-neutral-400"}>{it.text}</span>
                                </li>
                              );
                            })}
                          </ul>
                        </dd>
                      </div>
                    );
                  }
                  const signed = b.type === "file_upload" ? fileUploadUrls.get(b.id) : undefined;
                  return (
                    <div key={b.id} className="flex gap-2">
                      <dt className="font-medium text-neutral-500">{b.label}:</dt>
                      <dd>
                        {signed ? (
                          <a
                            href={signed}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-emerald-700 underline"
                          >
                            View uploaded file
                          </a>
                        ) : b.type === "calculation" ? (
                          // F10a: format like the buyer sees it
                          // ("$400.00"), not the raw stored "400".
                          <>{formatCalculationAnswer(b, v)}</>
                        ) : (
                          <>{Array.isArray(v) ? v.join(", ") : v}</>
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}
          </section>

          {order.address && (
            <section className="rounded-xl bg-white p-5 shadow-sm">
              <h2 className="font-semibold">Shipping address</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm">
                {[
                  order.address.name,
                  order.address.line1,
                  order.address.line2,
                  [order.address.city, order.address.state, order.address.postal]
                    .filter(Boolean)
                    .join(", "),
                  order.address.country,
                ]
                  .filter(Boolean)
                  .join("\n")}
              </p>
            </section>
          )}

          {order.payment_method && (
            <section className="rounded-xl bg-white p-5 shadow-sm">
              <h2 className="font-semibold">Payment method</h2>
              <dl className="mt-2 space-y-1 text-sm">
                <div className="flex gap-2">
                  <dt className="font-medium text-neutral-500">Method:</dt>
                  <dd>{order.payment_method}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="font-medium text-neutral-500">Verification:</dt>
                  <dd className="break-all font-mono text-[13px]">
                    {order.payment_verification || "(none provided)"}
                  </dd>
                </div>
              </dl>
              {order.payment_due && (
                <p className="mt-2 text-sm font-medium text-amber-700">
                  Payment due: placed with Request payment later, nothing collected yet.
                </p>
              )}
            </section>
          )}
          {!order.payment_method && order.payment_due && (
            <section className="rounded-xl bg-white p-5 shadow-sm">
              <h2 className="font-semibold">Payment method</h2>
              <p className="mt-2 text-sm font-medium text-amber-700">
                Payment due: placed with Request payment later, nothing collected yet.
              </p>
            </section>
          )}

          <section className="rounded-xl bg-white p-5 shadow-sm">
            <h2 className="font-semibold">Payment proof</h2>
            {order.payment_proof_url ? (
              proofUrl ? (
                <a href={proofUrl} target="_blank" rel="noreferrer" className="mt-2 block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={proofUrl}
                    alt="Payment proof uploaded by the buyer"
                    className="max-h-96 w-auto rounded-lg border border-neutral-200"
                  />
                  <span className="mt-1 block text-sm font-medium text-emerald-700 underline">
                    Open full size
                  </span>
                </a>
              ) : (
                <p className="mt-2 text-sm text-neutral-600">
                  A proof was uploaded ({order.payment_proof_url}), but this server has no
                  service-role key configured to view private files.
                </p>
              )
            ) : (
              <p className="mt-2 text-sm text-neutral-600">No proof uploaded with this order.</p>
            )}
          </section>
        </div>
      </div>

      <div className="mt-6 space-y-6">
        <OrderEditor
          submissionId={order.id}
          initialItems={(order.items ?? []).map((i) => ({
            product_id: i.product_id,
            variant_id: i.variant_id,
            product_name: i.product_name,
            variant_name: i.variant_name,
            quantity: i.quantity,
          }))}
          products={[...productsById.values()].map((p) => ({
            id: p.id,
            name: p.name,
            price_cents: p.price_cents,
            is_active: p.is_active,
            variants: p.variants.map((v) => ({
              id: v.id,
              name: v.name,
              price_cents: v.price_cents,
            })),
          }))}
          initialBuyer={{
            name: order.buyer_name,
            first_name: order.buyer_first_name,
            last_name: order.buyer_last_name,
            username: order.buyer_username,
            contact: order.buyer_contact,
            notes: order.buyer_notes,
          }}
          initialAddress={order.address}
          shippingOptions={shippingOptions.map((o) => ({
            id: o.id,
            name: o.name,
            is_active: o.is_active,
          }))}
          initialShippingId={order.shipping_option_id}
          recordedCoupons={recordedCouponCodes}
          initialSellerDiscount={
            adjustments.seller_discount
              ? {
                  kind: adjustments.seller_discount.kind,
                  value: adjustments.seller_discount.value,
                }
              : null
          }
          initialSellerCouponCode={adjustments.seller_coupon?.code ?? null}
          initialSellerNotes={order.seller_notes}
        />

        {editHistory.length > 0 && (
          <section className="rounded-xl bg-white p-5 shadow-sm">
            <h2 className="font-semibold">Edit history</h2>
            <ul className="mt-3 space-y-4">
              {[...editHistory].reverse().map((entry, idx) => (
                <li key={`${entry.at}-${idx}`} className="border-b border-neutral-100 pb-3 text-sm last:border-0 last:pb-0">
                  <p className="text-neutral-500">
                    {new Date(entry.at).toLocaleString()} ·{" "}
                    {entry.actor_kind === "buyer"
                      ? `Buyer${entry.actor_email ? ` (${entry.actor_email})` : ""}`
                      : (entry.actor_email ?? "Seller")}{" "}
                    · Total {formatMoney(entry.total_before_cents)} →{" "}
                    {formatMoney(entry.total_after_cents)}
                    {entry.buyer_notified ? " · Buyer emailed" : ""}
                    {entry.seller_notified ? " · Seller emailed" : ""}
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-neutral-700">
                    {entry.changes.map((c, ci) => (
                      <li key={ci}>{describeEditChange(c)}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
