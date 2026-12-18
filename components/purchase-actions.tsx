"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatMoney, type SubmissionItem } from "@/lib/types";

// The checkout address record's fields (same keys and labels the
// renderers use; kept local because the renderers keep theirs local).
const ADDRESS_FIELDS: { key: string; label: string }[] = [
  { key: "name", label: "Full name" },
  { key: "line1", label: "Street address" },
  { key: "line2", label: "Apt / suite (optional)" },
  { key: "city", label: "City" },
  { key: "state", label: "State / region" },
  { key: "postal", label: "ZIP / postal code" },
  { key: "country", label: "Country" },
];

/**
 * Buyer actions on the purchase detail page (P1-12): Pay & Upload
 * Proof for payment_due orders, and Edit Your Order while the order is
 * still Received. Both post to the /api/purchases routes, which
 * re-verify the claim rule and gates server-side; these components are
 * presentation only.
 */

// ------------------------------------------------------------ pay & proof
export function PurchasePayment({
  submissionId,
  slug,
  methodLabel,
  methodConfirmation,
  methodAddress,
  methodInstructions,
}: {
  submissionId: string;
  slug: string;
  methodLabel: string | null;
  methodConfirmation: "hash" | "screenshot" | null;
  methodAddress: string | null;
  methodInstructions: string | null;
}) {
  const router = useRouter();
  const [verification, setVerification] = useState("");
  const [proofPath, setProofPath] = useState<string | null>(null);
  const [proofName, setProofName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function uploadProof(file: File) {
    setError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("slug", slug);
      const res = await fetch("/api/upload-proof", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.path) {
        setError(data.error ?? "Upload failed.");
        return;
      }
      setProofPath(data.path as string);
      setProofName(file.name);
    } catch {
      setError("Upload failed. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  }

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/purchases/${submissionId}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proof_path: proofPath,
          verification: verification.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Saving your payment failed.");
        return;
      }
      router.refresh();
    } catch {
      setError("Saving your payment failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    "w-full min-w-0 box-border rounded-lg border border-black/15 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-black/40";

  return (
    <div className="space-y-3">
      {methodLabel && (
        <p className="text-sm text-neutral-700">
          Pay with <span className="font-semibold">{methodLabel}</span>
          {methodAddress && (
            <>
              {" "}
              to <span className="break-all font-mono text-[13px]">{methodAddress}</span>
            </>
          )}
          .
        </p>
      )}
      {methodInstructions && (
        <p className="whitespace-pre-wrap text-sm text-neutral-600">{methodInstructions}</p>
      )}
      {methodConfirmation === "hash" && (
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Transaction ID (TXID)
          </label>
          <input
            value={verification}
            onChange={(e) => setVerification(e.target.value)}
            placeholder="Paste the transaction hash from your wallet"
            className={inputCls}
          />
          <p className="mt-1 text-xs text-neutral-500">
            The hash from your wallet or exchange, not the payment address.
          </p>
        </div>
      )}
      <div>
        <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-500">
          {methodConfirmation === "hash" ? "Payment screenshot (optional)" : "Payment screenshot"}
        </label>
        {proofPath ? (
          <p className="text-sm text-neutral-700">
            Attached: <span className="font-medium">{proofName}</span>{" "}
            <button
              type="button"
              onClick={() => {
                setProofPath(null);
                setProofName("");
              }}
              className="ml-1 text-xs font-semibold text-red-700 underline"
            >
              Remove
            </button>
          </p>
        ) : (
          <input
            type="file"
            accept="image/*,.heic,.heif,application/pdf"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadProof(f);
            }}
            className="block w-full text-sm text-neutral-700 file:mr-3 file:rounded-lg file:border file:border-black/15 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-semibold"
          />
        )}
        {uploading && <p className="mt-1 text-xs text-neutral-500">Uploading...</p>}
      </div>
      {methodConfirmation === "screenshot" && (
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Confirmation details (optional)
          </label>
          <input
            value={verification}
            onChange={(e) => setVerification(e.target.value)}
            placeholder="Anything that helps the seller find your payment"
            className={inputCls}
          />
        </div>
      )}
      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>
      )}
      <button
        type="button"
        disabled={busy || uploading}
        onClick={() => void submit()}
        className="rounded-full bg-neutral-900 px-5 py-2 text-sm font-semibold text-white transition hover:bg-neutral-700 disabled:opacity-50"
      >
        {busy ? "Saving..." : "Send payment to seller"}
      </button>
    </div>
  );
}

// ------------------------------------------------------------ edit order
interface EditorRow {
  product_id: string;
  variant_id: string | null;
  quantity: number;
  product_name: string;
  variant_name: string | null;
  unit_price_cents: number;
}

export function BuyerOrderEditor({
  submissionId,
  items,
  buyerName,
  buyerContact,
  address,
  shippingOptions,
  shippingOptionId,
}: {
  submissionId: string;
  items: SubmissionItem[];
  buyerName: string;
  buyerContact: string;
  address: Record<string, string> | null;
  shippingOptions: { id: string; name: string; price_cents: number }[];
  shippingOptionId: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<EditorRow[]>(
    items
      .filter((i) => i.product_id)
      .map((i) => ({
        product_id: i.product_id as string,
        variant_id: i.variant_id,
        quantity: i.quantity,
        product_name: i.product_name,
        variant_name: i.variant_name,
        unit_price_cents: i.unit_price_cents,
      })),
  );
  // A line whose product is gone from the catalog cannot be re-priced,
  // so the whole editor closes (the seller editor hard-stops the same
  // way); the buyer contacts the seller instead.
  const hasOrphanLine = items.some((i) => !i.product_id);
  const [name, setName] = useState(buyerName);
  const [contact, setContact] = useState(buyerContact);
  const [addr, setAddr] = useState<Record<string, string>>(address ?? {});
  const [shipId, setShipId] = useState<string>(shippingOptionId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const inputCls =
    "w-full min-w-0 box-border rounded-lg border border-black/15 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-black/40";

  function setQty(idx: number, qty: number) {
    setRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, quantity: Math.max(0, qty) } : r)),
    );
  }

  async function save() {
    setError(null);
    setSavedNote(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/purchases/${submissionId}/edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // Quantity 0 = removed: the line is left out of the save,
          // which is how the edit executor removes a line.
          items: rows
            .filter((r) => r.quantity >= 1)
            .map((r) => ({
              product_id: r.product_id,
              variant_id: r.variant_id,
              quantity: r.quantity,
            })),
          buyer_name: name,
          buyer_contact: contact,
          address: addr,
          shipping_option_id: shipId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Saving your changes failed.");
        return;
      }
      setSavedNote(
        data.changed
          ? `Saved. New total: ${formatMoney(data.total_cents)}. The seller has been emailed about the change.`
          : "Nothing changed.",
      );
      setOpen(false);
      router.refresh();
    } catch {
      setError("Saving your changes failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (hasOrphanLine) {
    return (
      <p className="text-sm text-neutral-600">
        This order has an item that can no longer be edited here. Contact
        the seller to make a change.
      </p>
    );
  }

  if (!open) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-full border border-black/20 bg-white px-5 py-2 text-sm font-semibold text-neutral-900 transition hover:bg-black/5"
        >
          Edit your order
        </button>
        {savedNote && <p className="mt-2 text-sm text-emerald-700">{savedNote}</p>}
        <p className="mt-2 text-xs text-neutral-500">
          You can change quantities, your details, address, and delivery until the
          seller starts working on your order.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {rows.map((r, idx) => (
          <div
            key={`${r.product_id}-${r.variant_id ?? ""}`}
            className="flex items-center gap-3 rounded-lg border border-black/10 bg-white px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-neutral-900">
                {r.product_name}
                {r.variant_name ? ` (${r.variant_name})` : ""}
              </p>
              <p className="text-xs text-neutral-500">
                {formatMoney(r.unit_price_cents)} each
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQty(idx, r.quantity - 1)}
                className="h-7 w-7 rounded-full border border-black/15 text-sm font-bold"
              >
                -
              </button>
              <span className="w-8 text-center text-sm font-semibold">{r.quantity}</span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQty(idx, r.quantity + 1)}
                className="h-7 w-7 rounded-full border border-black/15 text-sm font-bold"
              >
                +
              </button>
            </div>
            <span className="w-20 text-right text-sm font-semibold">
              {formatMoney(r.unit_price_cents * r.quantity)}
            </span>
          </div>
        ))}
        <p className="text-xs text-neutral-500">
          Set a quantity to 0 to remove an item. Totals are re-checked against the
          seller&apos;s current prices when you save.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Your name
          </label>
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Email or contact
          </label>
          <input
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            className={inputCls}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {ADDRESS_FIELDS.map((f) => (
          <div key={f.key} className={f.key === "line1" || f.key === "line2" ? "sm:col-span-2" : ""}>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-500">
              {f.label}
            </label>
            <input
              value={addr[f.key] ?? ""}
              onChange={(e) => setAddr((a) => ({ ...a, [f.key]: e.target.value }))}
              className={inputCls}
            />
          </div>
        ))}
      </div>

      {shippingOptions.length > 0 && (
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Delivery
          </label>
          <div className="space-y-1.5">
            {shippingOptions.map((o) => (
              <label
                key={o.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-black/10 bg-white px-3 py-2 text-sm"
              >
                <input
                  type="radio"
                  name="buyer-shipping"
                  checked={shipId === o.id}
                  onChange={() => setShipId(o.id)}
                />
                <span className="flex-1">{o.name}</span>
                <span className="font-semibold">{formatMoney(o.price_cents)}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="rounded-full bg-neutral-900 px-5 py-2 text-sm font-semibold text-white transition hover:bg-neutral-700 disabled:opacity-50"
        >
          {busy ? "Saving..." : "Save changes"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setOpen(false)}
          className="rounded-full border border-black/20 bg-white px-5 py-2 text-sm font-semibold text-neutral-900 transition hover:bg-black/5"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
