import { couponDisplayCodes, type Submission } from "./types";
import { parseOrderAdjustments } from "./order-edit";

function esc(value: string | number | null | undefined): string {
  const s = value == null ? "" : String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * One row per submission item (plus one row for orders with no items),
 * so the CSV opens cleanly in Sheets/Excel for fulfillment.
 */
export function submissionsToCsv(submissions: Submission[]): string {
  const header = [
    "order_id",
    "order_number",
    "created_at",
    "status",
    "buyer_name",
    "buyer_first_name",
    "buyer_last_name",
    "buyer_username",
    "buyer_contact",
    "buyer_notes",
    "address",
    "product",
    "variant",
    "quantity",
    "unit_price",
    "line_total",
    "subtotal",
    "discount",
    "sale",
    "sale_discount",
    "coupon",
    "seller_discount",
    "seller_coupon",
    "seller_coupon_discount",
    "promotions",
    "shipping_method",
    "shipping",
    "order_total",
    "payment_method",
    "payment_adjustment",
    "payment_due",
    "payment_verification",
    "payment_proof",
    "answers",
  ];
  const rows: string[] = [header.join(",")];
  for (const sub of submissions) {
    const answers = Object.entries(sub.answers ?? {})
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join("; ") : v}`)
      .join(" | ");
    const address = sub.address
      ? Object.entries(sub.address)
          .filter(([, v]) => v)
          .map(([k, v]) => `${k}: ${v}`)
          .join(", ")
      : "";
    const base = [
      sub.id,
      sub.order_number ?? "",
      sub.created_at,
      sub.status,
      sub.buyer_name,
      sub.buyer_first_name ?? "",
      sub.buyer_last_name ?? "",
      sub.buyer_username ?? "",
      sub.buyer_contact,
      sub.buyer_notes ?? "",
      address,
    ];
    // Seller-applied adjustments (P1-11) export as their own columns,
    // distinct from the buyer's coupons, mirroring the order displays.
    // Absent adjustments (pre-migration rows) export blank/zero.
    const adjustments = parseOrderAdjustments(sub.adjustments);
    const tail = [
      (sub.subtotal_cents / 100).toFixed(2),
      (sub.discount_cents / 100).toFixed(2),
      sub.sale_name ?? "",
      ((sub.sale_discount_cents ?? 0) / 100).toFixed(2),
      couponDisplayCodes(sub).join(", "),
      ((adjustments.seller_discount?.discount_cents ?? 0) / 100).toFixed(2),
      adjustments.seller_coupon?.code ?? "",
      ((adjustments.seller_coupon?.discount_cents ?? 0) / 100).toFixed(2),
      sub.promo_summary ?? "",
      sub.shipping_name ?? "",
      (sub.shipping_cents / 100).toFixed(2),
      (sub.total_cents / 100).toFixed(2),
      sub.payment_method ?? "",
      ((sub.payment_adjustment_cents ?? 0) / 100).toFixed(2),
      sub.payment_due ? "yes" : "no",
      sub.payment_verification ?? "",
      sub.payment_proof_url ?? "",
      answers,
    ];
    const items = sub.items ?? [];
    if (items.length === 0) {
      rows.push([...base, "", "", "", "", "", ...tail].map(esc).join(","));
    } else {
      for (const item of items) {
        rows.push(
          [
            ...base,
            item.product_name,
            item.variant_name ?? "",
            item.quantity,
            (item.unit_price_cents / 100).toFixed(2),
            (item.line_total_cents / 100).toFixed(2),
            ...tail,
          ]
            .map(esc)
            .join(","),
        );
      }
    }
  }
  return rows.join("\n");
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
