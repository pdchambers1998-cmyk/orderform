"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { priceOrder, type CartItemInput } from "@/lib/pricing";
import { isManifestTheme, MANIFEST, MANIFEST_CARD_STYLE } from "@/lib/themes";
import { LoadBar, ManifestTitle, ProductStamps } from "@/components/Manifest";
import {
  effectiveBasePrice,
  formatMoney,
  type Block,
  type EzForm,
  type Product,
  type Promotion,
  type ShippingOption,
} from "@/lib/types";

interface CartLine extends CartItemInput {}

const ADDRESS_FIELDS: { key: string; label: string; required: boolean }[] = [
  { key: "name", label: "Full name", required: true },
  { key: "line1", label: "Street address", required: true },
  { key: "line2", label: "Apt / suite (optional)", required: false },
  { key: "city", label: "City", required: true },
  { key: "state", label: "State / region", required: false },
  { key: "postal", label: "ZIP / postal code", required: true },
  { key: "country", label: "Country", required: true },
];

export default function PublicOrderForm({
  form,
  products,
  shippingOptions,
  promotions,
}: {
  form: EzForm;
  products: Product[];
  shippingOptions: ShippingOption[];
  promotions: Promotion[];
}) {
  const theme = form.theme;
  const accent = theme.primary_color;
  const manifest = isManifestTheme(theme);
  const [lines, setLines] = useState<Record<string, CartLine>>({});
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
  const [placed, setPlaced] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("Scam or fraud");
  const [reportDetails, setReportDetails] = useState("");
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  const items = useMemo(() => Object.values(lines), [lines]);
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
  const moq = form.settings?.moq ?? 0;

  function setLine(product: Product, variantId: string | null, quantity: number) {
    const key = `${product.id}:${variantId ?? "base"}`;
    setLines((prev) => {
      const next = { ...prev };
      if (quantity <= 0) delete next[key];
      else next[key] = { product_id: product.id, variant_id: variantId, quantity };
      return next;
    });
  }
  function qtyFor(productId: string, variantId: string | null): number {
    return lines[`${productId}:${variantId ?? "base"}`]?.quantity ?? 0;
  }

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

  async function submitReport() {
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: form.slug, reason: reportReason, details: reportDetails }),
      });
      setReportMsg(res.ok ? "Report sent. Thank you." : "Could not send the report.");
    } catch {
      setReportMsg("Could not send the report.");
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (items.length === 0) return setError("Add at least one product to your order.");
    if (moq > 0 && priced.total_quantity < moq)
      return setError(`This form needs a minimum of ${moq} items.`);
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
      setPlaced(true);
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

  if (placed) {
    return (
      <div className={cardCls} style={cardStyle}>
        <p className="text-4xl">✅</p>
        <h2 className="mt-3 text-xl font-bold">Order placed</h2>
        <p className="mt-2 text-neutral-600">
          {form.settings?.success_message ||
            `Thanks, ${buyerName.split(" ")[0]}. Your order total is ${formatMoney(total)}. The seller has been notified and will reach out about payment and delivery.`}
        </p>
      </div>
    );
  }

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
        return (
          <header key={block.id} className="mb-2">
            {block.image_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={block.image_url} alt="" className="mb-4 w-full rounded-2xl object-cover" style={{ borderRadius: theme.block_radius }} />
            )}
            {manifest ? (
              <ManifestTitle
                title={block.heading || form.title}
                description={block.subheading || form.description}
                size="text-3xl"
              />
            ) : (
              <>
                <h1 className="text-2xl font-bold tracking-tight">{block.heading || form.title}</h1>
                {(block.subheading || form.description) && (
                  <p className="mt-2 whitespace-pre-wrap opacity-80">
                    {block.subheading || form.description}
                  </p>
                )}
              </>
            )}
          </header>
        );
      case "products":
        return (
          <section key={block.id} className="space-y-4">
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                now={now}
                accent={accent}
                cardStyle={cardStyle}
                manifest={manifest}
                qtyFor={qtyFor}
                setLine={setLine}
              />
            ))}
            {products.length === 0 && (
              <p className={cardCls} style={cardStyle}>This form has no products yet.</p>
            )}
          </section>
        );
      case "moq_progress": {
        if (moq <= 0) return null;
        const pct = Math.min(100, Math.round((priced.total_quantity / moq) * 100));
        if (manifest) {
          return (
            <section key={block.id} className={cardCls} style={cardStyle}>
              <LoadBar
                value={priced.total_quantity}
                max={moq}
                label={`Load ${priced.total_quantity} / ${moq}`}
                met={priced.total_quantity >= moq}
              />
              <p className="mt-2 text-xs font-medium" style={{ color: MANIFEST.ink, opacity: 0.75 }}>
                {priced.total_quantity >= moq
                  ? "Minimum's met. This crate can ship."
                  : `${moq - priced.total_quantity} more to load before this crate can ship.`}
              </p>
            </section>
          );
        }
        return (
          <section key={block.id} className={cardCls} style={cardStyle}>
            <div className="flex justify-between text-sm font-medium">
              <span>Minimum order: {moq} items</span>
              <span>{priced.total_quantity} / {moq}</span>
            </div>
            <div className="mt-2 h-3 overflow-hidden rounded-full bg-neutral-200">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${pct}%`, backgroundColor: accent }}
              />
            </div>
            <p className="mt-2 text-xs text-neutral-500">
              {priced.total_quantity >= moq
                ? "Minimum reached, you can place your order."
                : `Add ${moq - priced.total_quantity} more item${moq - priced.total_quantity === 1 ? "" : "s"} to order.`}
            </p>
          </section>
        );
      }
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

      <footer className="flex items-center justify-between pb-4 text-xs opacity-70">
        <span>
          {theme.powered_by && (
            <>
              Powered by <span className="font-semibold">OrderForm</span>
            </>
          )}
        </span>
        <button
          type="button"
          onClick={() => setReportOpen((v) => !v)}
          className="underline"
        >
          Report this form
        </button>
      </footer>
      {reportOpen && (
        <div className={`${cardCls} space-y-3`} style={cardStyle}>
          <label className="block text-sm font-medium">
            Reason
            <select value={reportReason} onChange={(e) => setReportReason(e.target.value)} className={inputCls}>
              <option>Scam or fraud</option>
              <option>Counterfeit or illegal goods</option>
              <option>Spam</option>
              <option>Other</option>
            </select>
          </label>
          <label className="block text-sm font-medium">
            Details (optional)
            <textarea value={reportDetails} onChange={(e) => setReportDetails(e.target.value)} rows={2} className={inputCls} />
          </label>
          <button
            type="button"
            onClick={submitReport}
            className={`px-4 py-2 text-sm font-semibold text-white ${manifest ? "mf-btn" : "rounded-lg"}`}
            style={{ backgroundColor: accent }}
          >
            Send report
          </button>
          {reportMsg && <p className="text-sm text-neutral-600">{reportMsg}</p>}
        </div>
      )}
    </form>
  );
}

function ProductCard({
  product,
  now,
  accent,
  cardStyle,
  manifest,
  qtyFor,
  setLine,
}: {
  product: Product;
  now: Date;
  accent: string;
  cardStyle: React.CSSProperties;
  manifest: boolean;
  qtyFor: (pid: string, v: string | null) => number;
  setLine: (p: Product, v: string | null, qty: number) => void;
}) {
  const hasVariants = product.variants.length > 0;
  const [variantId, setVariantId] = useState<string | null>(
    hasVariants ? product.variants[0].id : null,
  );
  const base = effectiveBasePrice(product, now);
  const onSale = product.sale_price_cents != null && base === product.sale_price_cents && product.sale_price_cents < product.price_cents;
  const variant = product.variants.find((v) => v.id === variantId) ?? null;
  const price = variant ? variant.price_cents : base;
  const qty = qtyFor(product.id, variantId);
  const maxQty = product.stock_quantity ?? 999;

  const countdown = useMemo(() => {
    if (!onSale || !product.sale_ends_at) return null;
    const ms = new Date(product.sale_ends_at).getTime() - now.getTime();
    if (ms <= 0) return null;
    const hours = Math.floor(ms / 3_600_000);
    const days = Math.floor(hours / 24);
    if (days >= 1) return `Sale ends in ${days}d ${hours % 24}h`;
    const mins = Math.floor(ms / 60000);
    return hours >= 1 ? `Sale ends in ${hours}h ${mins % 60}m` : `Sale ends in ${mins}m`;
  }, [onSale, product.sale_ends_at, now]);

  return (
    <article
      className={`${manifest ? "relative" : ""} overflow-hidden bg-white text-neutral-900`}
      style={cardStyle}
    >
      {manifest && <ProductStamps onSale={onSale} stock={product.stock_quantity} />}
      <div className="flex gap-4 p-4">
        {product.image_url ? (
          <Image
            src={product.image_url}
            alt={product.name}
            width={96}
            height={96}
            className={`h-24 w-24 shrink-0 object-cover ${manifest ? "border-2 border-[#12263A] bg-[#DCEFFF]" : "rounded-xl"}`}
            style={manifest ? { borderRadius: 8 } : undefined}
            unoptimized={!product.image_url.includes("supabase.co")}
          />
        ) : (
          <div
            className={`flex h-24 w-24 shrink-0 items-center justify-center text-3xl ${manifest ? "border-2 border-[#12263A] bg-[#DCEFFF]" : "rounded-xl bg-neutral-100"}`}
            style={manifest ? { borderRadius: 8 } : undefined}
          >
            📦
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold leading-snug">
            {product.name}
            {product.label && (
              <span
                className="ml-2 rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold text-white"
                style={{ backgroundColor: accent }}
              >
                {product.label}
              </span>
            )}
          </h3>
          {product.description && (
            <p className="mt-0.5 line-clamp-2 text-sm text-neutral-500">{product.description}</p>
          )}
          <p className="mt-1 font-semibold" style={{ color: accent }}>
            {formatMoney(price)}
            {(product.compare_at_cents ?? 0) > price && (
              <span className="ml-2 font-normal text-neutral-400 line-through">
                {formatMoney(product.compare_at_cents!)}
              </span>
            )}
            {onSale && !variant && (
              <span className="ml-2 font-normal text-neutral-400 line-through">
                {formatMoney(product.price_cents)}
              </span>
            )}
          </p>
          {countdown && <p className="text-xs font-medium text-red-600">{countdown}</p>}
          {product.pricing_tiers.length > 0 && (
            <p className="text-xs text-neutral-500">
              Bulk: {product.pricing_tiers.map((t) => `${t.min_qty}+ at ${formatMoney(t.price_cents)}`).join(" · ")}
            </p>
          )}
          {product.stock_quantity != null &&
            (manifest ? (
              product.stock_quantity > 0 && product.stock_quantity <= 25 ? (
                <div className="mt-2 max-w-[220px]">
                  <LoadBar
                    value={product.stock_quantity}
                    max={25}
                    label={`Left ${product.stock_quantity}`}
                  />
                </div>
              ) : product.stock_quantity === 0 ? (
                <p className="text-xs font-bold" style={{ color: MANIFEST.ink }}>
                  None left on the dock.
                </p>
              ) : (
                <p className="text-xs text-neutral-500">{product.stock_quantity} on the dock</p>
              )
            ) : (
              <p className="text-xs text-neutral-500">Only {product.stock_quantity} available</p>
            ))}
        </div>
      </div>
      {hasVariants && (
        <div className="flex flex-wrap gap-2 px-4 pb-2">
          {product.variants.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setVariantId(v.id)}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ${manifest ? "mf-chip bg-[#FFF6E8]" : "border"}`}
              style={
                v.id === variantId
                  ? { backgroundColor: accent, borderColor: accent, color: "#fff" }
                  : undefined
              }
            >
              {v.name} · {formatMoney(v.price_cents)}
            </button>
          ))}
        </div>
      )}
      <div
        className={`flex items-center justify-between px-4 pb-4 ${manifest ? "mf-tear mx-4 px-0 pt-3" : "pt-1"}`}
      >
        <span className="text-sm text-neutral-500">Quantity</span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Decrease quantity"
            onClick={() => setLine(product, variantId, Math.max(0, qty - 1))}
            className={`h-9 w-9 rounded-full text-lg font-bold hover:bg-neutral-100 ${manifest ? "mf-chip bg-[#FFF6E8]" : "border border-neutral-300"}`}
          >
            −
          </button>
          <span className="w-6 text-center font-semibold">{qty}</span>
          <button
            type="button"
            aria-label="Increase quantity"
            disabled={qty >= maxQty}
            onClick={() => setLine(product, variantId, qty + 1)}
            className={`h-9 w-9 rounded-full text-lg font-bold hover:bg-neutral-100 disabled:opacity-40 ${manifest ? "mf-chip bg-[#FFF6E8]" : "border border-neutral-300"}`}
          >
            +
          </button>
        </div>
      </div>
    </article>
  );
}
