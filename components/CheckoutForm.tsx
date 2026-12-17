"use client";

import { useEffect, useMemo, useState } from "react";
import { priceOrder, type CartItemInput } from "@/lib/pricing";
import { isManifestTheme, MANIFEST_CARD_STYLE } from "@/lib/themes";
import {
  formatMoney,
  type Block,
  type EzForm,
  type Product,
  type Promotion,
  type ShippingOption,
} from "@/lib/types";

/**
 * The checkout half of the public form, shared by storefront mode: it renders
 * every block except form_header / products / moq_progress (the store grid
 * replaces the product list, and storefronts have no MOQ) and submits through
 * the exact same pipeline as the group-buy form: live totals from
 * lib/pricing.ts, coupon checks via /api/coupon, proof uploads via
 * /api/upload-proof, and the order itself via /api/submit (which re-prices
 * server-side). Group-buy mode keeps using PublicOrderForm untouched.
 */

const ADDRESS_FIELDS: { key: string; label: string; required: boolean }[] = [
  { key: "name", label: "Full name", required: true },
  { key: "line1", label: "Street address", required: true },
  { key: "line2", label: "Apt / suite (optional)", required: false },
  { key: "city", label: "City", required: true },
  { key: "state", label: "State / region", required: false },
  { key: "postal", label: "ZIP / postal code", required: true },
  { key: "country", label: "Country", required: true },
];

export default function CheckoutForm({
  form,
  products,
  shippingOptions,
  promotions,
  items,
  onBack,
  onPlaced,
}: {
  form: EzForm;
  products: Product[];
  shippingOptions: ShippingOption[];
  promotions: Promotion[];
  items: CartItemInput[];
  onBack: () => void;
  onPlaced: (totalCents: number, buyerName: string) => void;
}) {
  const theme = form.theme;
  const accent = theme.primary_color;
  const manifest = isManifestTheme(theme);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [buyerName, setBuyerName] = useState("");
  const [buyerContact, setBuyerContact] = useState("");
  const [buyerNotes, setBuyerNotes] = useState("");
  const [address, setAddress] = useState<Record<string, string>>({});
  const [shippingId, setShippingId] = useState<string | null>(
    shippingOptions.length === 1 ? shippingOptions[0].id : null,
  );
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discount_cents: number;
    fingerprint: string;
  } | null>(null);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [proofPath, setProofPath] = useState<string | null>(null);
  const [proofMsg, setProofMsg] = useState<string | null>(null);
  const [honeypot, setHoneypot] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  const fingerprint = useMemo(
    () =>
      items
        .map((i) => `${i.product_id}:${i.variant_id ?? ""}:${i.quantity}`)
        .sort()
        .join("|") + `#${shippingId ?? ""}`,
    [items, shippingId],
  );
  const shippingOption = shippingOptions.find((s) => s.id === shippingId) ?? null;
  const priced = useMemo(
    () => priceOrder({ products, items, shippingOption, promotions, now }),
    [products, items, shippingOption, promotions, now],
  );
  const couponDiscount =
    appliedCoupon && appliedCoupon.fingerprint === fingerprint
      ? appliedCoupon.discount_cents
      : 0;
  const total = priced.total_cents - couponDiscount;

  async function applyCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponMsg(null);
    try {
      const res = await fetch("/api/coupon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: form.slug, code, items }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        discount_cents?: number;
        error?: string;
      };
      if (data.ok) {
        setAppliedCoupon({
          code,
          discount_cents: data.discount_cents ?? 0,
          fingerprint,
        });
        setCouponMsg(`Applied: -${formatMoney(data.discount_cents ?? 0)}`);
      } else {
        setAppliedCoupon(null);
        setCouponMsg(data.error ?? "That code is not valid.");
      }
    } catch {
      setCouponMsg("Could not check the code. It will be validated when you place the order.");
    }
  }

  async function uploadProof(file: File) {
    setProofMsg("Uploading...");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("slug", form.slug);
    try {
      const res = await fetch("/api/upload-proof", { method: "POST", body: fd });
      const data = (await res.json()) as { path?: string; error?: string };
      if (!res.ok || !data.path) throw new Error(data.error ?? "Upload failed.");
      setProofPath(data.path);
      setProofMsg("Proof uploaded.");
    } catch (err) {
      setProofMsg(err instanceof Error ? err.message : "Upload failed.");
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (items.length === 0) return setError("Your cart is empty.");
    if (shippingOptions.length > 0 && !shippingId)
      return setError("Please choose a shipping option.");
    if (!buyerName.trim() || !buyerContact.trim())
      return setError("Your name and contact are required.");
    const proofBlock = form.blocks.find((b) => b.type === "payment_proof");
    if (proofBlock?.required && !proofPath)
      return setError("Please upload your payment proof.");
    for (const block of form.blocks) {
      if (!block.required) continue;
      if (["short_text", "long_text", "dropdown", "checkboxes", "radio", "number", "email", "phone"].includes(block.type)) {
        const v = answers[block.id];
        if (v == null || v === "" || (Array.isArray(v) && v.length === 0))
          return setError(`"${block.label}" is required.`);
      }
    }
    setBusy(true);
    try {
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: form.slug,
          buyer_name: buyerName.trim(),
          buyer_contact: buyerContact.trim(),
          buyer_notes: buyerNotes.trim() || null,
          address: form.blocks.some((b) => b.type === "address") ? address : null,
          answers,
          items,
          shipping_option_id: shippingId,
          coupon_code:
            appliedCoupon && appliedCoupon.fingerprint === fingerprint
              ? appliedCoupon.code
              : couponInput.trim() || null,
          payment_proof_url: proofPath,
          website: honeypot,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Submission failed.");
      onPlaced(total, buyerName.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed.");
      setBusy(false);
    }
  }

  const cardStyle: React.CSSProperties = manifest
    ? MANIFEST_CARD_STYLE
    : {
        borderRadius: theme.block_radius,
        ...(theme.block_border_style === "shadow"
          ? { boxShadow: "0 1px 4px rgba(0,0,0,0.10)" }
          : theme.block_border_style === "solid"
            ? { border: "1px solid rgba(0,0,0,0.15)" }
            : theme.block_border_style === "dashed"
              ? { border: "1.5px dashed rgba(0,0,0,0.30)" }
              : {}),
      };
  const cardCls = manifest ? "text-neutral-900 p-5" : "bg-white text-neutral-900 p-5";
  const inputCls = manifest
    ? "mt-1 w-full rounded-xl border-2 border-[#12263A] px-3 py-2 bg-[#FFF6E8] text-neutral-900"
    : "mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 bg-white text-neutral-900";

  function renderFieldBlock(block: Block) {
    const value = answers[block.id];
    const set = (v: string | string[]) => setAnswers((a) => ({ ...a, [block.id]: v }));
    return (
      <div key={block.id}>
        <label className="block text-sm font-medium">
          {block.label}
          {block.required && <span className="text-red-600"> *</span>}
        </label>
        {block.help_text && <p className="text-xs text-neutral-500">{block.help_text}</p>}
        {(block.type === "short_text" || block.type === "email" || block.type === "phone") && (
          <input
            type={block.type === "email" ? "email" : block.type === "phone" ? "tel" : "text"}
            value={(value as string) ?? ""}
            onChange={(e) => set(e.target.value)}
            placeholder={block.placeholder}
            className={inputCls}
          />
        )}
        {block.type === "number" && (
          <input
            type="number"
            value={(value as string) ?? ""}
            onChange={(e) => set(e.target.value)}
            placeholder={block.placeholder}
            className={inputCls}
          />
        )}
        {block.type === "long_text" && (
          <textarea
            value={(value as string) ?? ""}
            onChange={(e) => set(e.target.value)}
            placeholder={block.placeholder}
            rows={3}
            className={inputCls}
          />
        )}
        {block.type === "dropdown" && (
          <select value={(value as string) ?? ""} onChange={(e) => set(e.target.value)} className={inputCls}>
            <option value="">Select...</option>
            {(block.options ?? []).map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>
        )}
        {block.type === "radio" && (
          <div className="mt-1 space-y-1.5">
            {(block.options ?? []).map((o) => (
              <label key={o} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={block.id}
                  checked={value === o}
                  onChange={() => set(o)}
                  className="h-4 w-4"
                />
                {o}
              </label>
            ))}
          </div>
        )}
        {block.type === "checkboxes" && (
          <div className="mt-1 space-y-1.5">
            {(block.options ?? []).map((o) => {
              const selected = ((value as string[]) ?? []).includes(o);
              return (
                <label key={o} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={(e) => {
                      const current = (value as string[]) ?? [];
                      set(e.target.checked ? [...current, o] : current.filter((x) => x !== o));
                    }}
                    className="h-4 w-4"
                  />
                  {o}
                </label>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  function renderBlock(block: Block) {
    switch (block.type) {
      case "form_header":
      case "products":
      case "moq_progress":
        // The store grid replaces the product list; storefronts have no MOQ;
        // the store renders its own header.
        return null;
      case "customer_info":
        return (
          <section key={block.id} className={`${cardCls} space-y-4`} style={cardStyle}>
            <h2 className="font-semibold">Your details</h2>
            <label className="block text-sm font-medium">
              Name <span className="text-red-600">*</span>
              <input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} className={inputCls} placeholder="Your name" />
            </label>
            <label className="block text-sm font-medium">
              Contact (Telegram handle, email, or phone) <span className="text-red-600">*</span>
              <input value={buyerContact} onChange={(e) => setBuyerContact(e.target.value)} className={inputCls} placeholder="@yourhandle" />
            </label>
            <label className="block text-sm font-medium">
              Notes (optional)
              <textarea value={buyerNotes} onChange={(e) => setBuyerNotes(e.target.value)} rows={2} className={inputCls} />
            </label>
          </section>
        );
      case "address":
        return (
          <section key={block.id} className={`${cardCls} space-y-4`} style={cardStyle}>
            <h2 className="font-semibold">Shipping address</h2>
            {shippingOptions.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Shipping method <span className="text-red-600">*</span></p>
                {shippingOptions.map((s) => (
                  <label key={s.id} className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 px-3 py-2 text-sm">
                    <span className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="shipping"
                        checked={shippingId === s.id}
                        onChange={() => setShippingId(s.id)}
                        className="h-4 w-4"
                      />
                      <span>
                        <span className="font-medium">{s.name}</span>
                        {s.description && <span className="block text-xs text-neutral-500">{s.description}</span>}
                      </span>
                    </span>
                    <span className="font-medium">{s.price_cents === 0 ? "Free" : formatMoney(s.price_cents)}</span>
                  </label>
                ))}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {ADDRESS_FIELDS.map((f) => (
                <label key={f.key} className={`block text-sm font-medium ${f.key === "line1" || f.key === "name" ? "sm:col-span-2" : ""}`}>
                  {f.label}
                  {f.required && <span className="text-red-600"> *</span>}
                  <input
                    value={address[f.key] ?? ""}
                    onChange={(e) => setAddress((a) => ({ ...a, [f.key]: e.target.value }))}
                    className={inputCls}
                  />
                </label>
              ))}
            </div>
          </section>
        );
      case "payment_instructions":
        return block.text ? (
          <section key={block.id} className={cardCls} style={cardStyle}>
            <h2 className="font-semibold">How to pay</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-neutral-700">{block.text}</p>
          </section>
        ) : null;
      case "payment_proof":
        return (
          <section key={block.id} className={cardCls} style={cardStyle}>
            <h2 className="font-semibold">
              Payment proof {block.required && <span className="text-red-600">*</span>}
            </h2>
            <p className="mt-1 text-sm text-neutral-600">
              {block.instructions || "Upload a screenshot or receipt of your payment."}
            </p>
            <input
              type="file"
              accept="image/*,application/pdf"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void uploadProof(f);
              }}
              className="mt-3 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
            {proofMsg && (
              <p className={`mt-2 text-sm ${proofPath ? "text-emerald-700" : "text-neutral-500"}`}>{proofMsg}</p>
            )}
          </section>
        );
      case "coupon":
        return (
          <section key={block.id} className={cardCls} style={cardStyle}>
            <h2 className="font-semibold">Coupon code</h2>
            <div className="mt-2 flex gap-2">
              <input
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 uppercase"
                placeholder="CODE"
              />
              <button
                type="button"
                onClick={applyCoupon}
                className={`shrink-0 px-4 py-2 font-semibold text-white ${manifest ? "mf-btn" : "rounded-lg"}`}
                style={{ backgroundColor: accent }}
              >
                Apply
              </button>
            </div>
            {couponMsg && <p className="mt-2 text-sm text-neutral-600">{couponMsg}</p>}
            {appliedCoupon && appliedCoupon.fingerprint !== fingerprint && (
              <p className="mt-1 text-xs text-amber-700">Your cart changed. Apply the code again to refresh the discount.</p>
            )}
          </section>
        );
      default:
        return (
          <section key={block.id} className={cardCls} style={cardStyle}>
            {renderFieldBlock(block)}
          </section>
        );
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <input
        type="text"
        name="website"
        value={honeypot}
        onChange={(e) => setHoneypot(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        className="absolute -left-[9999px] h-0 w-0 opacity-0"
        aria-hidden="true"
      />

      <button
        type="button"
        onClick={onBack}
        className="text-sm font-medium underline opacity-80 hover:opacity-100"
      >
        ← Back to the store
      </button>

      <section className={cardCls} style={cardStyle}>
        <h2 className="font-semibold">Your cart</h2>
        <ul className="mt-2 divide-y divide-neutral-100">
          {priced.lines.map((line) => (
            <li key={`${line.product_id}:${line.variant_name ?? ""}`} className="flex items-center justify-between py-2 text-sm">
              <span>
                {line.product_name}
                {line.variant_name && <span className="text-neutral-500"> ({line.variant_name})</span>}
                <span className="text-neutral-500"> × {line.quantity}</span>
              </span>
              <span className="font-medium">{formatMoney(line.line_total_cents)}</span>
            </li>
          ))}
        </ul>
        {priced.lines.length === 0 && (
          <p className="mt-2 text-sm text-neutral-500">Your cart is empty.</p>
        )}
      </section>

      {form.blocks.map((block) => renderBlock(block))}

      <div className="sticky bottom-3 rounded-2xl bg-neutral-900 p-4 text-white shadow-lg">
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-neutral-300">Subtotal</dt>
            <dd>{formatMoney(priced.subtotal_cents + priced.promo_discount_cents)}</dd>
          </div>
          {priced.discount_cents + couponDiscount > 0 && (
            <div className="flex justify-between text-emerald-300">
              <dt>Discounts</dt>
              <dd>-{formatMoney(priced.discount_cents + couponDiscount)}</dd>
            </div>
          )}
          {priced.promo_summary.length > 0 && (
            <p className="text-xs text-neutral-400">{priced.promo_summary.join(" · ")}</p>
          )}
          <div className="flex justify-between">
            <dt className="text-neutral-300">Shipping</dt>
            <dd>{shippingOption ? formatMoney(priced.shipping_cents) : "Select at checkout"}</dd>
          </div>
          <div className="flex justify-between border-t border-neutral-700 pt-2 text-base font-bold">
            <dt>Total</dt>
            <dd>{formatMoney(total)}</dd>
          </div>
        </dl>
        {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className={`mt-3 w-full py-3 font-semibold text-white disabled:opacity-50 ${manifest ? "mf-btn" : "rounded-xl"}`}
          style={{ backgroundColor: accent }}
        >
          {busy ? "Placing order..." : "Place order"}
        </button>
        <p className="mt-2 text-center text-xs text-neutral-400">
          No payment is taken here. The seller will contact you to arrange it.
        </p>
      </div>
    </form>
  );
}
