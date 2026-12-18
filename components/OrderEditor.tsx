"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney } from "@/lib/types";

/**
 * Edit Order (P1-11): the seller-side editor on the order detail page.
 * It collects the new state of the order (items, buyer, address,
 * shipping, coupons, seller adjustments) and posts it to
 * /api/orders/edit, which re-prices everything server-side through the
 * single pricing engine: this component never computes or submits a
 * total. Saving refreshes the page so the detail above shows the
 * server's numbers.
 */

export interface EditorItem {
  product_id: string | null;
  variant_id: string | null;
  product_name: string;
  variant_name: string | null;
  quantity: number;
}

export interface EditorProduct {
  id: string;
  name: string;
  price_cents: number;
  is_active: boolean;
  variants: { id: string; name: string; price_cents: number | null }[];
}

export interface EditorShippingOption {
  id: string;
  name: string;
  is_active: boolean;
}

const ADDRESS_FIELDS: { key: string; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "line1", label: "Address line 1" },
  { key: "line2", label: "Address line 2" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "postal", label: "ZIP / postal code" },
  { key: "country", label: "Country" },
];

const inputCls =
  "w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm";
const labelCls = "block text-sm text-neutral-600";

export default function OrderEditor({
  submissionId,
  initialItems,
  products,
  initialBuyer,
  initialAddress,
  shippingOptions,
  initialShippingId,
  recordedCoupons,
  initialSellerDiscount,
  initialSellerCouponCode,
  initialSellerNotes,
}: {
  submissionId: string;
  initialItems: EditorItem[];
  products: EditorProduct[];
  initialBuyer: {
    name: string;
    first_name: string | null;
    last_name: string | null;
    username: string | null;
    contact: string;
    notes: string | null;
  };
  initialAddress: Record<string, string> | null;
  shippingOptions: EditorShippingOption[];
  initialShippingId: string | null;
  recordedCoupons: string[];
  initialSellerDiscount: { kind: "percent" | "fixed"; value: number } | null;
  initialSellerCouponCode: string | null;
  initialSellerNotes: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<EditorItem[]>(initialItems);
  const [buyer, setBuyer] = useState({
    name: initialBuyer.name,
    first_name: initialBuyer.first_name ?? "",
    last_name: initialBuyer.last_name ?? "",
    username: initialBuyer.username ?? "",
    contact: initialBuyer.contact,
    notes: initialBuyer.notes ?? "",
  });
  const [address, setAddress] = useState<Record<string, string>>(
    initialAddress ?? {},
  );
  const [shippingId, setShippingId] = useState<string>(initialShippingId ?? "");
  const [keptCoupons, setKeptCoupons] = useState<string[]>(recordedCoupons);
  const [discountOn, setDiscountOn] = useState(Boolean(initialSellerDiscount));
  const [discountKind, setDiscountKind] = useState<"percent" | "fixed">(
    initialSellerDiscount?.kind ?? "percent",
  );
  const [discountValue, setDiscountValue] = useState<string>(
    initialSellerDiscount
      ? initialSellerDiscount.kind === "fixed"
        ? String(initialSellerDiscount.value / 100)
        : String(initialSellerDiscount.value)
      : "",
  );
  const [sellerCoupon, setSellerCoupon] = useState(initialSellerCouponCode ?? "");
  const [sellerNotes, setSellerNotes] = useState(initialSellerNotes ?? "");
  const [notifyBuyer, setNotifyBuyer] = useState(false);
  const [addProductId, setAddProductId] = useState("");
  const [addVariantId, setAddVariantId] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const addableProducts = products.filter((p) => p.is_active);
  const addProduct = addableProducts.find((p) => p.id === addProductId);

  function addLine() {
    if (!addProduct) return;
    const variant = addProduct.variants.find((v) => v.id === addVariantId);
    setItems((prev) => {
      const key = (i: EditorItem) =>
        `${i.product_id}::${i.variant_id ?? ""}`;
      const line: EditorItem = {
        product_id: addProduct.id,
        variant_id: variant?.id ?? null,
        product_name: addProduct.name,
        variant_name: variant?.name ?? null,
        quantity: 1,
      };
      const existing = prev.find((i) => key(i) === key(line));
      if (existing) {
        return prev.map((i) =>
          key(i) === key(line) ? { ...i, quantity: i.quantity + 1 } : i,
        );
      }
      return [...prev, line];
    });
    setAddProductId("");
    setAddVariantId("");
  }

  async function save() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      if (items.some((i) => !i.product_id)) {
        throw new Error("Every line needs a product before saving.");
      }
      let sellerDiscount: { kind: "percent" | "fixed"; value: number } | null =
        null;
      if (discountOn) {
        const parsed = Number(discountValue);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new Error("Enter a seller discount amount, or turn it off.");
        }
        sellerDiscount =
          discountKind === "percent"
            ? { kind: "percent", value: Math.round(parsed) }
            : { kind: "fixed", value: Math.round(parsed * 100) };
      }
      const edit: Record<string, unknown> = {
        items: items.map((i) => ({
          product_id: i.product_id,
          variant_id: i.variant_id,
          quantity: i.quantity,
        })),
        buyer_name: buyer.name,
        buyer_first_name: buyer.first_name || null,
        buyer_last_name: buyer.last_name || null,
        buyer_username: buyer.username || null,
        buyer_contact: buyer.contact,
        buyer_notes: buyer.notes || null,
        address:
          Object.values(address).some((v) => v.trim()) ? address : null,
        shipping_option_id: shippingId || null,
        keep_coupon_codes: keptCoupons,
        seller_discount: sellerDiscount,
        seller_coupon_code: sellerCoupon.trim() || null,
        notify_buyer: notifyBuyer,
      };
      // Seller notes ride along only when actually edited here, so a
      // stale editor never overwrites notes saved from the notes box.
      if (sellerNotes !== (initialSellerNotes ?? "")) {
        edit.seller_notes = sellerNotes;
      }
      const res = await fetch("/api/orders/edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submission_id: submissionId, edit }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        changed?: boolean;
        total_cents?: number;
      };
      if (!res.ok) throw new Error(data.error ?? "Could not save the edit.");
      setMessage(
        data.changed
          ? `Saved. New total: ${formatMoney(data.total_cents ?? 0)}.`
          : "No changes to save.",
      );
      if (data.changed) router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the edit.");
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <section className="rounded-xl bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Edit order</h2>
            <p className="mt-1 text-sm text-neutral-500">
              Fix items, quantities, buyer details, shipping, or apply a seller
              discount. Totals are recalculated on save.
            </p>
          </div>
          <button
            onClick={() => setOpen(true)}
            className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700"
          >
            Edit this order
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-xl bg-white p-5 shadow-sm">
      <h2 className="font-semibold">Edit order</h2>
      <p className="mt-1 text-sm text-neutral-500">
        Saving recalculates the order at current catalog prices, sale, and
        coupon terms. Stock and coupon redemptions are adjusted to match.
      </p>

      <h3 className="mt-5 text-sm font-semibold">Items</h3>
      <ul className="mt-2 space-y-2">
        {items.map((item, idx) => (
          <li key={`${item.product_id}::${item.variant_id ?? ""}::${idx}`} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-48 flex-1">
              {item.product_name}
              {item.variant_name ? ` (${item.variant_name})` : ""}
            </span>
            <label className="flex items-center gap-1 text-neutral-500">
              Qty
              <input
                type="number"
                min={1}
                step={1}
                value={item.quantity}
                onChange={(e) =>
                  setItems((prev) =>
                    prev.map((p, i) =>
                      i === idx
                        ? { ...p, quantity: Math.max(0, Math.floor(Number(e.target.value) || 0)) }
                        : p,
                    ),
                  )
                }
                className="w-20 rounded-lg border border-neutral-300 px-2 py-1.5 text-sm"
              />
            </label>
            <button
              onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
              className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className={labelCls}>
          Add a product
          <select
            value={addProductId}
            onChange={(e) => {
              setAddProductId(e.target.value);
              setAddVariantId("");
            }}
            className="mt-1 block w-56 rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm"
          >
            <option value="">Choose a product…</option>
            {addableProducts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({formatMoney(p.price_cents)})
              </option>
            ))}
          </select>
        </label>
        {addProduct && addProduct.variants.length > 0 && (
          <label className={labelCls}>
            Option
            <select
              value={addVariantId}
              onChange={(e) => setAddVariantId(e.target.value)}
              className="mt-1 block w-48 rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm"
            >
              <option value="">Base product</option>
              {addProduct.variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.price_cents != null ? ` (${formatMoney(v.price_cents)})` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          onClick={addLine}
          disabled={!addProduct}
          className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50 disabled:opacity-50"
        >
          Add line
        </button>
      </div>

      <h3 className="mt-6 text-sm font-semibold">Buyer</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <label className={labelCls}>
          Name
          <input className={inputCls} value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} />
        </label>
        <label className={labelCls}>
          Contact (email or phone)
          <input className={inputCls} value={buyer.contact} onChange={(e) => setBuyer({ ...buyer, contact: e.target.value })} />
        </label>
        <label className={labelCls}>
          First name
          <input className={inputCls} value={buyer.first_name} onChange={(e) => setBuyer({ ...buyer, first_name: e.target.value })} />
        </label>
        <label className={labelCls}>
          Last name
          <input className={inputCls} value={buyer.last_name} onChange={(e) => setBuyer({ ...buyer, last_name: e.target.value })} />
        </label>
        <label className={labelCls}>
          Username
          <input className={inputCls} value={buyer.username} onChange={(e) => setBuyer({ ...buyer, username: e.target.value })} />
        </label>
        <label className={labelCls}>
          Buyer notes
          <input className={inputCls} value={buyer.notes} onChange={(e) => setBuyer({ ...buyer, notes: e.target.value })} />
        </label>
      </div>

      <h3 className="mt-6 text-sm font-semibold">Shipping address</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {ADDRESS_FIELDS.map((f) => (
          <label key={f.key} className={labelCls}>
            {f.label}
            <input
              className={inputCls}
              value={address[f.key] ?? ""}
              onChange={(e) => setAddress({ ...address, [f.key]: e.target.value })}
            />
          </label>
        ))}
      </div>

      <h3 className="mt-6 text-sm font-semibold">Shipping option</h3>
      <select
        value={shippingId}
        onChange={(e) => setShippingId(e.target.value)}
        className="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm sm:w-72"
      >
        <option value="">No shipping</option>
        {shippingOptions.map((o) => (
          <option key={o.id} value={o.id} disabled={!o.is_active && o.id !== initialShippingId}>
            {o.name}
            {!o.is_active ? " (no longer offered)" : ""}
          </option>
        ))}
      </select>

      {recordedCoupons.length > 0 && (
        <>
          <h3 className="mt-6 text-sm font-semibold">Buyer coupons on this order</h3>
          <p className="mt-1 text-xs text-neutral-500">
            Uncheck a coupon to remove it from the order. Its redemption is
            released when you save.
          </p>
          <div className="mt-2 space-y-1">
            {recordedCoupons.map((code) => (
              <label key={code} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={keptCoupons.includes(code)}
                  onChange={(e) =>
                    setKeptCoupons((prev) =>
                      e.target.checked
                        ? [...prev, code]
                        : prev.filter((c) => c !== code),
                    )
                  }
                />
                {code}
              </label>
            ))}
          </div>
        </>
      )}

      <h3 className="mt-6 text-sm font-semibold">Seller adjustments</h3>
      <p className="mt-1 text-xs text-neutral-500">
        Recorded separately from the buyer&apos;s own coupons, and shown as
        their own lines in the totals.
      </p>
      <div className="mt-3 space-y-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={discountOn}
            onChange={(e) => setDiscountOn(e.target.checked)}
          />
          Manual discount
        </label>
        {discountOn && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={discountKind}
              onChange={(e) => setDiscountKind(e.target.value as "percent" | "fixed")}
              className="rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm"
            >
              <option value="percent">Percent off</option>
              <option value="fixed">Fixed amount off</option>
            </select>
            <input
              type="number"
              min={0}
              step={discountKind === "percent" ? 1 : "0.01"}
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              placeholder={discountKind === "percent" ? "10" : "5.00"}
              className="w-28 rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
            <span className="text-sm text-neutral-500">
              {discountKind === "percent" ? "% of merchandise after other discounts" : "dollars"}
            </span>
          </div>
        )}
        <label className={labelCls}>
          Apply a coupon for the buyer (its limits are bypassed)
          <input
            className={`${inputCls} mt-1 sm:w-72`}
            value={sellerCoupon}
            onChange={(e) => setSellerCoupon(e.target.value)}
            placeholder="Coupon code"
          />
        </label>
        <label className={labelCls}>
          Seller notes (private)
          <textarea
            className={`${inputCls} mt-1`}
            rows={3}
            value={sellerNotes}
            onChange={(e) => setSellerNotes(e.target.value)}
          />
        </label>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-4 border-t border-neutral-100 pt-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={notifyBuyer}
            onChange={(e) => setNotifyBuyer(e.target.checked)}
          />
          Email buyer about this change
        </label>
        <button
          onClick={save}
          disabled={saving}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
        <button
          onClick={() => setOpen(false)}
          disabled={saving}
          className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50"
        >
          Cancel
        </button>
        {message && <span className="text-sm text-emerald-700">{message}</span>}
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>
    </section>
  );
}
