"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import CheckoutForm, { type PlacedDetails } from "@/components/CheckoutForm";
import { LoadBar, ManifestTitle, ProductStamps } from "@/components/Manifest";
import {
  PaymentMethodSummary,
  ProductGallery,
  ProductGoalBar,
  ProductLinksList,
  ProductTagBadges,
  ProductVolumeLine,
  QuantityControl,
  SoldGoalSection,
} from "@/components/form-ui";
import { goalProducts, type SoldCounts } from "@/lib/sold-goals";
import { priceOrder, type CartItemInput } from "@/lib/pricing";
import type { CheckoutPrefill } from "@/lib/saved-info";
import { isManifestTheme, MANIFEST, MANIFEST_CARD_STYLE } from "@/lib/themes";
import {
  effectiveBasePrice,
  formatMoney,
  formatOrderNumber,
  freeShippingOfferCents,
  lowStockCount,
  pricingTierLabel,
  productImages,
  resolveProductDisplay,
  sortProductsTagsFirst,
  storeLayout,
  unitPriceFor,
  variantBasePrice,
  variantOutOfStock,
  variantPublished,
  variantSaleLive,
  variantStock,
  variantStockSuffix,
  type BoothForm,
  type Product,
  type ProductVariant,
  type Promotion,
  type ResolvedProductDisplay,
  type ShippingOption,
} from "@/lib/types";

/**
 * Storefront mode for /f/[slug]: a store, not an order sheet. Buyers browse a
 * product grid with category filters and search, open a product detail view,
 * and fill a cart (persisted in localStorage under the form slug) before
 * checking out through CheckoutForm, which posts to the same /api/submit
 * pipeline the group-buy form uses.
 */

interface CartLine extends CartItemInput {}

const cartKey = (slug: string) => `orderform-cart:${slug}`;
const lineKey = (l: CartItemInput) => `${l.product_id}:${l.variant_id ?? "base"}`;

export default function Storefront({
  form,
  products,
  shippingOptions,
  promotions,
  preview = false,
  prefill = null,
  soldCounts = null,
}: {
  form: BoothForm;
  products: Product[];
  shippingOptions: ShippingOption[];
  promotions: Promotion[];
  /**
   * Builder preview: browse and fill a cart exactly like a buyer, but the
   * cart stays in memory (never the buyer's localStorage cart for this
   * slug) and checkout renders with ordering disabled.
   */
  preview?: boolean;
  /** Signed-in buyer's saved checkout info (P1-12), passed to CheckoutForm. */
  prefill?: CheckoutPrefill | null;
  /** Sold goal counts from product_sold_counts; null = no goal bars. */
  soldCounts?: SoldCounts | null;
}) {
  const theme = form.theme;
  const accent = theme.primary_color;
  const manifest = isManifestTheme(theme);
  const layout = storeLayout(form);
  // Product Display settings (P1-10), shared with the group-buy renderer.
  const display = resolveProductDisplay(form.settings);
  // Free-shipping offer (#35): announced above the catalog whenever
  // the policy is on, not just revealed in the totals once the
  // threshold is met.
  const freeShipOffer = freeShippingOfferCents(form.settings?.sale);
  const [lines, setLines] = useState<Record<string, CartLine>>({});
  const [hydrated, setHydrated] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [selected, setSelected] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [view, setView] = useState<"store" | "checkout" | "placed">("store");
  const [placedDetails, setPlacedDetails] = useState<PlacedDetails | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  // Restore the cart from localStorage once, dropping anything stale.
  // Preview skips both cart effects: the cart is memory-only there.
  useEffect(() => {
    if (preview) {
      setHydrated(true);
      return;
    }
    try {
      const raw = window.localStorage.getItem(cartKey(form.slug));
      if (raw) {
        const stored = JSON.parse(raw) as CartItemInput[];
        const next: Record<string, CartLine> = {};
        for (const item of stored) {
          const product = products.find((p) => p.id === item.product_id);
          if (!product || !(item.quantity > 0)) continue;
          // P1-10: a stored line for an unpublished variant is dropped,
          // and quantities clamp to variant stock and MAX/ORDER too.
          const variant = item.variant_id
            ? product.variants.find((v) => v.id === item.variant_id)
            : null;
          if (item.variant_id && (!variant || !variantPublished(variant))) continue;
          let max = product.stock_quantity ?? 999;
          if (variant) {
            max = Math.min(
              max,
              variantStock(variant) ?? 999,
              variant.max_per_order != null && variant.max_per_order > 0
                ? variant.max_per_order
                : 999,
            );
          }
          next[lineKey(item)] = { ...item, quantity: Math.min(item.quantity, max) };
        }
        setLines(next);
      }
    } catch {
      // A corrupt cart is just an empty cart.
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.slug, preview]);

  useEffect(() => {
    if (preview) return;
    if (!hydrated) return;
    try {
      window.localStorage.setItem(cartKey(form.slug), JSON.stringify(Object.values(lines)));
    } catch {
      // Storage full/blocked: the cart still works in memory.
    }
  }, [lines, hydrated, form.slug, preview]);

  const items = useMemo(() => Object.values(lines), [lines]);
  const priced = useMemo(
    () => priceOrder({ products, items, promotions, sale: form.settings?.sale ?? null, now }),
    [products, items, promotions, form.settings?.sale, now],
  );
  const cartCount = priced.total_quantity;

  const categories = useMemo(() => {
    const seen: string[] = [];
    for (const p of products) {
      const c = p.category?.trim();
      if (c && !seen.includes(c)) seen.push(c);
    }
    return seen;
  }, [products]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortProductsTagsFirst(products.filter((p) => {
      if (category && (p.category?.trim() || "") !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.description ?? "").toLowerCase().includes(q) ||
        (p.category ?? "").toLowerCase().includes(q)
      );
    }), display.tags_first);
  }, [products, category, query, display.tags_first]);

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

  const headerBlock = form.blocks.find((b) => b.type === "form_header");
  // Launch-test fix #9: the MOQ Progress block (cart load bar + the
  // per-product Sold goal section) renders on the store page too, not
  // only at checkout - the list layout has always rendered it inline.
  const moqBlock = form.blocks.find((b) => b.type === "moq_progress");
  const moq = form.settings?.moq ?? 0;
  const hasGoalProducts = soldCounts ? goalProducts(products).length > 0 : false;
  const showMoqSection = Boolean(moqBlock) && (hasGoalProducts || moq > 0);
  // Launch-test fix #15: the seller's store-grid column setting;
  // unset keeps the responsive default (2, then 3 on wide screens).
  const gridCls =
    display.columns === 1
      ? "grid grid-cols-1 gap-4"
      : display.columns === 2
        ? "grid grid-cols-2 gap-4"
        : "grid grid-cols-2 gap-4 lg:grid-cols-3";

  if (view === "placed") {
    return (
      <div className="bg-white p-5 text-neutral-900" style={cardStyle}>
        <p className="text-4xl">✅</p>
        <h2 className="mt-3 text-xl font-bold">{form.settings?.thank_you_heading || "Order placed"}</h2>
        {placedDetails?.orderNumber && (
          <p className="mt-1 text-lg font-bold" style={{ color: accent }}>
            Order {formatOrderNumber(placedDetails.orderNumber)}
          </p>
        )}
        <p className="mt-2 text-neutral-600">
          {form.settings?.success_message ||
            (placedDetails?.verification?.trim() || placedDetails?.proofSubmitted
              ? // F10e: payment was submitted WITH the order; never
                // tell the buyer the seller will "reach out about
                // payment" they have already made.
                `Thanks, ${placedDetails?.buyerName.split(" ")[0] ?? "friend"}. Your order total is ${formatMoney(placedDetails?.totalCents ?? 0)}. Your payment was submitted with your order; the seller will confirm it shortly and reach out about delivery.`
              : `Thanks, ${placedDetails?.buyerName.split(" ")[0] ?? "friend"}. Your order total is ${formatMoney(placedDetails?.totalCents ?? 0)}. The seller has been notified and will reach out about payment and delivery.`)}
        </p>
        {placedDetails && placedDetails.lines.length > 0 && (
          <div className="mt-4 border-t border-neutral-200 pt-3">
            <ul className="space-y-1 text-sm">
              {placedDetails.lines.map((l) => (
                <li key={`${l.product_id}:${l.variant_name ?? ""}`} className="flex justify-between gap-4">
                  <span>
                    {l.quantity} × {l.product_name}
                    {l.variant_name && <span className="text-neutral-500"> ({l.variant_name})</span>}
                  </span>
                  <span className="font-medium">{formatMoney(l.line_total_cents)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-2 space-y-1 border-t border-neutral-200 pt-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-neutral-600">Subtotal</dt>
                <dd>{formatMoney(placedDetails.subtotalCents)}</dd>
              </div>
              {placedDetails.discountCents > 0 && (
                <div className="flex justify-between">
                  <dt className="text-neutral-600">Discounts</dt>
                  <dd>-{formatMoney(placedDetails.discountCents)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-neutral-600">
                  Shipping{placedDetails.shippingName ? ` (${placedDetails.shippingName})` : ""}
                </dt>
                <dd>{formatMoney(placedDetails.shippingCents)}</dd>
              </div>
              {placedDetails.paymentAdjCents !== 0 && (
                <div className="flex justify-between">
                  <dt className="text-neutral-600">
                    {placedDetails.paymentAdjCents > 0 ? "Payment fee" : "Payment discount"}
                  </dt>
                  <dd>
                    {placedDetails.paymentAdjCents > 0 ? "+" : "-"}
                    {formatMoney(Math.abs(placedDetails.paymentAdjCents))}
                  </dd>
                </div>
              )}
              <div className="flex justify-between border-t border-neutral-200 pt-2 text-base font-bold">
                <dt>Total</dt>
                <dd>{formatMoney(placedDetails.totalCents)}</dd>
              </div>
            </dl>
          </div>
        )}
        {placedDetails?.method && (
          <PaymentMethodSummary
            method={placedDetails.method}
            totalCents={placedDetails.totalCents}
            verification={placedDetails.verification || undefined}
            proofSubmitted={placedDetails.proofSubmitted}
            payLater={placedDetails.payLater}
            adjustmentSummary={placedDetails.adjustmentSummary}
          />
        )}
        <button
          type="button"
          onClick={() => setView("store")}
          className={`mt-4 px-4 py-2 font-semibold text-white ${manifest ? "mf-btn" : "rounded-lg"}`}
          style={{ backgroundColor: accent }}
        >
          Back to the store
        </button>
      </div>
    );
  }

  if (view === "checkout") {
    return (
      <div className="mx-auto w-full max-w-xl">
        <CheckoutForm
          form={form}
          products={products}
          shippingOptions={shippingOptions}
          promotions={promotions}
          preview={preview}
          prefill={prefill}
          soldCounts={soldCounts}
          items={items}
          onBack={() => setView("store")}
          onPlaced={(details) => {
            setPlacedDetails(details);
            setLines({});
            try {
              window.localStorage.removeItem(cartKey(form.slug));
            } catch {
              // Nothing to clean up if storage is unavailable.
            }
            setView("placed");
          }}
        />
      </div>
    );
  }

  return (
    <div>
      <header className="mb-6">
        {headerBlock?.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={headerBlock.image_url} alt="" className="mb-4 w-full rounded-2xl object-cover" style={{ borderRadius: theme.block_radius }} />
        )}
        {manifest ? (
          <ManifestTitle
            title={headerBlock?.heading || form.title}
            description={headerBlock?.subheading || form.description}
            size="text-4xl"
          />
        ) : (
          <>
            <h1 className="text-3xl font-bold tracking-tight">
              {headerBlock?.heading || form.title}
            </h1>
            {(headerBlock?.subheading || form.description) && (
              <p className="mt-2 whitespace-pre-wrap opacity-80">
                {headerBlock?.subheading || form.description}
              </p>
            )}
          </>
        )}
      </header>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search products..."
          className={
            manifest
              ? "w-full rounded-full border-2 border-[#12263A] bg-[#FFF6E8] px-4 py-2.5 text-neutral-900 sm:max-w-xs"
              : "w-full rounded-full border border-neutral-300 bg-white px-4 py-2.5 text-neutral-900 shadow-sm sm:max-w-xs"
          }
        />
        {categories.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCategory(null)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${manifest ? `mf-chip bg-[#FFF6E8] ${category === null ? "mf-chip-on" : ""}` : "border"}`}
              style={
                category === null
                  ? { backgroundColor: accent, borderColor: accent, color: "#fff" }
                  : manifest
                    ? undefined
                    : { backgroundColor: "#fff", borderColor: "rgba(0,0,0,0.15)", color: "#171717" }
              }
            >
              All
            </button>
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(category === c ? null : c)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${manifest ? `mf-chip bg-[#FFF6E8] ${category === c ? "mf-chip-on" : ""}` : "border"}`}
                style={
                  category === c
                    ? { backgroundColor: accent, borderColor: accent, color: "#fff" }
                    : manifest
                      ? undefined
                      : { backgroundColor: "#fff", borderColor: "rgba(0,0,0,0.15)", color: "#171717" }
                }
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>

      {(form.settings?.moq ?? 0) > 0 &&
        !form.blocks.some((b) => b.type === "moq_progress") && (
          <p className="mb-3 px-1 text-sm font-medium text-neutral-600">
            Minimum order: {form.settings?.moq} item
            {form.settings?.moq === 1 ? "" : "s"}
          </p>
        )}

      {showMoqSection && moqBlock && (
        <section className="mb-4 bg-white p-5 text-neutral-900" style={cardStyle}>
          {hasGoalProducts && (
            <SoldGoalSection
              products={products}
              soldCounts={soldCounts}
              accent={accent}
              manifest={manifest}
              heading={moqBlock.heading || "Group Buy Progress"}
              helperText={moqBlock.text || "Progress by product."}
            />
          )}
          {moq > 0 && (
            <div className={hasGoalProducts ? "mt-5" : undefined}>
              <LoadBar
                value={priced.total_quantity}
                max={moq}
                label={`Load ${priced.total_quantity} / ${moq}`}
                met={priced.total_quantity >= moq}
              />
              <p className="mt-2 text-xs font-medium text-neutral-500">
                {priced.total_quantity >= moq
                  ? "Minimum reached, you can place your order."
                  : `Add ${moq - priced.total_quantity} more item${moq - priced.total_quantity === 1 ? "" : "s"} to order.`}
              </p>
            </div>
          )}
        </section>
      )}

      {freeShipOffer != null && (
        <p className="mb-3 px-1 text-sm font-medium text-neutral-600">
          Free shipping on orders of {formatMoney(freeShipOffer)} or more.
        </p>
      )}

      {visible.length === 0 ? (
        <p className="bg-white p-5 text-neutral-900" style={cardStyle}>
          {products.length === 0
            ? "This store has no products yet."
            : "Nothing matches that search. Try a different category or term."}
        </p>
      ) : layout === "grid" ? (
        <div className={gridCls}>
          {visible.map((product) => (
            <StoreCard
              key={product.id}
              product={product}
              now={now}
              accent={accent}
              cardStyle={cardStyle}
              manifest={manifest}
              display={display}
              soldCount={soldCounts ? (soldCounts[product.id] ?? 0) : undefined}
              subtotal={priced.lines
                .filter((l) => l.product_id === product.id)
                .reduce((s, l) => s + l.line_total_cents, 0)}
              onOpen={() => setSelected(product)}
              onQuickAdd={() => {
                // Quick-add uses the first PUBLISHED variant (P1-10).
                const first = product.variants.find(variantPublished);
                setLine(product, first?.id ?? null, qtyFor(product.id, first?.id ?? null) + 1);
              }}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((product) => (
            <StoreListCard
              key={product.id}
              product={product}
              now={now}
              accent={accent}
              cardStyle={cardStyle}
              manifest={manifest}
              display={display}
              soldCount={soldCounts ? (soldCounts[product.id] ?? 0) : undefined}
              subtotal={priced.lines
                .filter((l) => l.product_id === product.id)
                .reduce((s, l) => s + l.line_total_cents, 0)}
              onOpen={() => setSelected(product)}
              onQuickAdd={() => {
                // Quick-add uses the first PUBLISHED variant (P1-10).
                const first = product.variants.find(variantPublished);
                setLine(product, first?.id ?? null, qtyFor(product.id, first?.id ?? null) + 1);
              }}
            />
          ))}
        </div>
      )}

      <footer className="flex items-center justify-between pb-24 pt-8 text-xs opacity-70">
        <span>
          {theme.powered_by && (
            <>
              Powered by <span className="font-semibold">BoothForm</span>
            </>
          )}
        </span>
        <Link href={`/store/${form.owner_id}`} className="underline">
          More from this seller
        </Link>
      </footer>

      {/* Floating cart button */}
      <button
        type="button"
        onClick={() => setCartOpen(true)}
        className={`fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full px-5 py-3 font-semibold text-white ${manifest ? "mf-btn" : "shadow-xl"}`}
        style={{ backgroundColor: accent }}
      >
        🛒 Cart
        {cartCount > 0 && (
          <span className="rounded-full bg-white/25 px-2 py-0.5 text-sm">{cartCount}</span>
        )}
        {cartCount > 0 && <span>{formatMoney(priced.subtotal_cents)}</span>}
      </button>

      {/* Product detail modal */}
      {selected && (
        <ProductDetail
          product={selected}
          now={now}
          accent={accent}
          cardStyle={cardStyle}
          manifest={manifest}
          display={display}
          soldCount={soldCounts ? (soldCounts[selected.id] ?? 0) : undefined}
          qtyFor={qtyFor}
          onClose={() => setSelected(null)}
          onAdd={(variantId, qty) => {
            setLine(selected, variantId, qtyFor(selected.id, variantId) + qty);
            setSelected(null);
            setCartOpen(true);
          }}
        />
      )}

      {/* Cart drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
          <button
            type="button"
            aria-label="Close cart"
            onClick={() => setCartOpen(false)}
            className="absolute inset-0 bg-black/40"
          />
          <aside className="relative flex h-full w-full max-w-sm flex-col bg-white text-neutral-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-neutral-200 p-4">
              <h2 className="font-semibold">Your cart</h2>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded-full border border-neutral-300 px-3 py-1 text-sm font-medium"
              >
                Close
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {priced.lines.length === 0 && (
                <p className="text-sm text-neutral-500">Your cart is empty. Add something from the store.</p>
              )}
              <ul className="space-y-4">
                {priced.lines.map((line) => {
                  const product = products.find((p) => p.id === line.product_id)!;
                  const lineVariant = line.variant_name
                    ? product.variants.find((v) => v.name === line.variant_name)
                    : undefined;
                  const variantId = lineVariant?.id ?? null;
                  // P1-10: the drawer cap folds in variant stock and the
                  // variant's MAX/ORDER, not just the product's stock.
                  const maxQty = Math.min(
                    product.stock_quantity ?? 999,
                    lineVariant ? (variantStock(lineVariant) ?? 999) : 999,
                    lineVariant?.max_per_order != null && lineVariant.max_per_order > 0
                      ? lineVariant.max_per_order
                      : 999,
                  );
                  return (
                    <li key={`${line.product_id}:${line.variant_name ?? ""}`} className="flex gap-3">
                      {productImages(product)[0] ? (
                        <Image
                          src={productImages(product)[0]}
                          alt={product.name}
                          width={56}
                          height={56}
                          className="h-14 w-14 shrink-0 rounded-lg object-cover"
                          unoptimized={!productImages(product)[0].includes("supabase.co")}
                        />
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-xl">
                          📦
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold leading-snug">
                          {line.product_name}
                          {line.variant_name && (
                            <span className="font-normal text-neutral-500"> ({line.variant_name})</span>
                          )}
                        </p>
                        <p className="text-sm text-neutral-500">
                          {formatMoney(line.unit_price_cents)} each
                        </p>
                        <div className="mt-1.5 flex items-center gap-2.5">
                          <QuantityControl
                            qty={line.quantity}
                            max={maxQty}
                            style={display.quantity_style}
                            small
                            onQty={(q) => setLine(product, variantId, q)}
                            ariaLabel={`Quantity for ${line.product_name}`}
                          />
                          <button
                            type="button"
                            onClick={() => setLine(product, variantId, 0)}
                            className="ml-1 text-xs font-medium text-red-600"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                      <span className="text-sm font-semibold">{formatMoney(line.line_total_cents)}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="border-t border-neutral-200 p-4">
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt className="text-neutral-500">Subtotal</dt>
                  <dd className="font-semibold">{formatMoney(priced.subtotal_cents)}</dd>
                </div>
                {priced.promo_discount_cents > 0 && (
                  <>
                    <div className="flex justify-between text-emerald-700">
                      <dt>Promo savings included</dt>
                      <dd>-{formatMoney(priced.promo_discount_cents)}</dd>
                    </div>
                    {priced.promo_summary.length > 0 && (
                      <p className="text-xs text-neutral-500">{priced.promo_summary.join(" · ")}</p>
                    )}
                  </>
                )}
                {priced.sale_discount_cents > 0 && (
                  <>
                    <div className="flex justify-between text-emerald-700">
                      <dt>{priced.sale_name ?? "Sale"} savings included</dt>
                      <dd>-{formatMoney(priced.sale_discount_cents)}</dd>
                    </div>
                    {priced.sale_summary.length > 0 && (
                      <p className="text-xs text-neutral-500">{priced.sale_summary.join(" · ")}</p>
                    )}
                  </>
                )}
              </dl>
              <p className="mt-1 text-xs text-neutral-500">
                Shipping and coupons are figured at checkout.
              </p>
              <button
                type="button"
                disabled={priced.lines.length === 0}
                onClick={() => {
                  setCartOpen(false);
                  setView("checkout");
                }}
                className={`mt-3 w-full py-3 font-semibold text-white disabled:opacity-50 ${manifest ? "mf-btn" : "rounded-xl"}`}
                style={{ backgroundColor: accent }}
              >
                Checkout
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

function StoreCard({
  product,
  now,
  accent,
  cardStyle,
  manifest,
  display,
  subtotal,
  soldCount,
  onOpen,
  onQuickAdd,
}: {
  product: Product;
  now: Date;
  accent: string;
  cardStyle: React.CSSProperties;
  manifest: boolean;
  display: ResolvedProductDisplay;
  subtotal: number;
  /** Units sold toward the product's Sold goal; undefined = counts unavailable, no bar. */
  soldCount?: number;
  onOpen: () => void;
  onQuickAdd: () => void;
}) {
  const base = effectiveBasePrice(product, now);
  const onSale =
    product.sale_price_cents != null &&
    base === product.sale_price_cents &&
    product.sale_price_cents < product.price_cents;
  const soldOut = product.stock_quantity === 0;
  // Unpublished variants are not offered (P1-10): the "from" price and
  // the variant count run over the published set, sale-aware.
  const publishedVariants = product.variants.filter(variantPublished);
  const hasVariants = publishedVariants.length > 0;
  const fromPrice = hasVariants
    ? Math.min(...publishedVariants.map((v) => variantBasePrice(v, now)))
    : base;
  const images = productImages(product);
  const inCart = subtotal > 0;
  const lowCount = lowStockCount(product.stock_quantity, display.low_stock_threshold);
  // Image Size (P1-10): unset keeps the grid card's legacy 4:3 gallery.
  const galleryCls =
    display.image_size === "small"
      ? { box: "h-[120px] w-full overflow-hidden", img: "h-[120px] w-full cursor-pointer object-cover" }
      : display.image_size === "medium"
        ? { box: "h-[200px] w-full overflow-hidden", img: "h-[200px] w-full cursor-pointer object-cover" }
        : display.image_size === "large"
          ? { box: "h-[320px] w-full overflow-hidden", img: "h-[320px] w-full cursor-pointer object-cover" }
          : display.image_size === "square"
            ? { box: "aspect-square w-full overflow-hidden", img: "aspect-square w-full cursor-pointer object-cover" }
            : display.image_size === "original"
              ? { box: "w-full overflow-hidden", img: "h-auto w-full cursor-pointer" }
              : { box: "aspect-[4/3] w-full overflow-hidden", img: "aspect-[4/3] w-full cursor-pointer object-cover" };
  const selectedStyle: React.CSSProperties = inCart
    ? {
        ...cardStyle,
        boxShadow: [cardStyle.boxShadow, `0 0 0 2px ${accent}`]
          .filter(Boolean)
          .join(", "),
      }
    : cardStyle;

  return (
    <article
      className={`${manifest ? "relative" : ""} flex flex-col overflow-hidden bg-white text-neutral-900`}
      style={selectedStyle}
    >
      {manifest && <ProductStamps onSale={onSale} stock={product.stock_quantity} />}
      <div className={`block ${manifest ? "bg-[#DCEFFF]" : ""}`}>
        {images.length > 0 ? (
          <ProductGallery
            images={images}
            alt={product.name}
            className={galleryCls.box}
            imgClassName={galleryCls.img}
            onImageClick={onOpen}
          />
        ) : (
          <button type="button" onClick={onOpen} className="block w-full text-left">
            <div
              className={`flex aspect-[4/3] w-full items-center justify-center text-5xl ${manifest ? "bg-[#DCEFFF]" : "bg-neutral-100"}`}
            >
              📦
            </div>
          </button>
        )}
      </div>
      <div className="flex flex-1 flex-col p-3.5">
        <button type="button" onClick={onOpen} className="text-left">
          <h3 className="font-semibold leading-snug">
            {product.name}
            {product.label && (
              <span
                className="ml-2 inline-block whitespace-nowrap rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold text-white"
                style={{ backgroundColor: accent }}
              >
                {product.label}
              </span>
            )}
            <ProductTagBadges product={product} accent={accent} show={display.show_tags} />
          </h3>
          {product.category?.trim() && (
            <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-neutral-400">
              {product.category.trim()}
            </p>
          )}
          <ProductVolumeLine product={product} />
          {product.description && (
            <p className="mt-0.5 line-clamp-4 text-sm text-neutral-500">{product.description}</p>
          )}
        </button>
        <ProductLinksList product={product} />
        <div className={manifest ? "mf-tear mt-auto pt-3" : "mt-auto pt-2.5"}>
          <p className="font-semibold" style={{ color: accent }}>
            {hasVariants && (
              <span className="mr-1 text-xs font-normal text-neutral-400">from</span>
            )}
            {formatMoney(fromPrice)}
            {(product.compare_at_cents ?? 0) > base && !hasVariants && (
              <span className="ml-2 font-normal text-neutral-400 line-through">
                {formatMoney(product.compare_at_cents!)}
              </span>
            )}
            {onSale && !hasVariants && (
              <span className="ml-2 font-normal text-neutral-400 line-through">
                {formatMoney(product.price_cents)}
              </span>
            )}
          </p>
          {manifest ? (
            soldOut ? null : display.low_stock_threshold == null ? (
              product.stock_quantity != null && product.stock_quantity <= 25 ? (
                <div className="mt-1.5">
                  <LoadBar
                    value={product.stock_quantity}
                    max={25}
                    label={`Left ${product.stock_quantity}`}
                  />
                </div>
              ) : product.stock_quantity != null ? (
                <p className="mt-0.5 text-xs text-neutral-500">{product.stock_quantity} on the dock</p>
              ) : null
            ) : lowCount != null ? (
              <div className="mt-1.5">
                <LoadBar
                  value={lowCount}
                  max={Math.max(display.low_stock_threshold, 1)}
                  label={`Left ${lowCount}`}
                />
              </div>
            ) : null
          ) : soldOut ? (
            <p className="mt-0.5 text-xs font-semibold text-red-600">Sold out</p>
          ) : display.low_stock_threshold == null ? (
            product.stock_quantity != null ? (
              <p className="mt-0.5 text-xs text-neutral-500">Only {product.stock_quantity} available</p>
            ) : null
          ) : lowCount != null ? (
            <p className="mt-0.5 text-xs text-neutral-500">Only {lowCount} left</p>
          ) : null}
          <ProductGoalBar
            product={product}
            sold={soldCount}
            accent={accent}
            manifest={manifest}
            className="mt-2"
          />
          {inCart && (
            <p className="mt-1.5 text-xs font-bold" style={{ color: accent }}>
              ✓ In cart: {formatMoney(subtotal)}
            </p>
          )}
          <button
            type="button"
            disabled={soldOut}
            onClick={onQuickAdd}
            className={`mt-2.5 w-full py-2 text-sm font-semibold text-white disabled:opacity-40 ${manifest ? "mf-btn" : "rounded-lg"}`}
            style={{ backgroundColor: accent }}
          >
            {hasVariants && publishedVariants[0] ? `Add ${publishedVariants[0].name} — ${formatMoney(variantBasePrice(publishedVariants[0], now))}` : "Add to cart"}
          </button>
        </div>
      </div>
    </article>
  );
}

/**
 * Stacked-layout catalog card: one wide row per product, image left and
 * details right, flowing down the page reference-style. Clicking the image or
 * the name opens the same detail modal the grid uses; the Add button is the
 * same quick-add as the grid card.
 */
function StoreListCard({
  product,
  now,
  accent,
  cardStyle,
  manifest,
  display,
  subtotal,
  soldCount,
  onOpen,
  onQuickAdd,
}: {
  product: Product;
  now: Date;
  accent: string;
  cardStyle: React.CSSProperties;
  manifest: boolean;
  display: ResolvedProductDisplay;
  subtotal: number;
  /** Units sold toward the product's Sold goal; undefined = counts unavailable, no bar. */
  soldCount?: number;
  onOpen: () => void;
  onQuickAdd: () => void;
}) {
  const base = effectiveBasePrice(product, now);
  const onSale =
    product.sale_price_cents != null &&
    base === product.sale_price_cents &&
    product.sale_price_cents < product.price_cents;
  const soldOut = product.stock_quantity === 0;
  // Unpublished variants are not offered (P1-10), same rule as the grid
  // card. (Image Size is not applied here: the stacked card's image is
  // a fixed rail, not a gallery.)
  const publishedVariants = product.variants.filter(variantPublished);
  const hasVariants = publishedVariants.length > 0;
  const fromPrice = hasVariants
    ? Math.min(...publishedVariants.map((v) => variantBasePrice(v, now)))
    : base;
  const images = productImages(product);
  const inCart = subtotal > 0;
  const lowCount = lowStockCount(product.stock_quantity, display.low_stock_threshold);
  const selectedStyle: React.CSSProperties = inCart
    ? {
        ...cardStyle,
        boxShadow: [cardStyle.boxShadow, `0 0 0 2px ${accent}`]
          .filter(Boolean)
          .join(", "),
      }
    : cardStyle;

  return (
    <article
      className={`${manifest ? "relative" : ""} flex overflow-hidden bg-white text-neutral-900`}
      style={selectedStyle}
    >
      {manifest && <ProductStamps onSale={onSale} stock={product.stock_quantity} />}
      <div className={`relative w-32 shrink-0 self-stretch sm:w-44 ${manifest ? "bg-[#DCEFFF]" : "bg-neutral-100"}`}>
        {images.length > 0 ? (
          <ProductGallery
            images={images}
            alt={product.name}
            className="absolute inset-0 overflow-hidden"
            imgClassName="h-full w-full cursor-pointer object-cover"
            onImageClick={onOpen}
          />
        ) : (
          <button
            type="button"
            onClick={onOpen}
            aria-label={`View ${product.name}`}
            className="flex h-full min-h-32 w-full items-center justify-center text-4xl"
          >
            📦
          </button>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-4">
        <button type="button" onClick={onOpen} className="text-left">
          <h3 className="font-semibold leading-snug">
            {product.name}
            {product.label && (
              <span
                className="ml-2 inline-block whitespace-nowrap rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold text-white"
                style={{ backgroundColor: accent }}
              >
                {product.label}
              </span>
            )}
            <ProductTagBadges product={product} accent={accent} show={display.show_tags} />
          </h3>
          {product.category?.trim() && (
            <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-neutral-400">
              {product.category.trim()}
            </p>
          )}
          <ProductVolumeLine product={product} />
          {product.description && (
            <p className="mt-0.5 line-clamp-4 text-sm text-neutral-500">{product.description}</p>
          )}
        </button>
        <ProductLinksList product={product} />
        <div className={manifest ? "mf-tear mt-auto pt-3" : "mt-auto pt-2.5"}>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="font-semibold" style={{ color: accent }}>
                {hasVariants && (
                  <span className="mr-1 text-xs font-normal text-neutral-400">from</span>
                )}
                {formatMoney(fromPrice)}
                {(product.compare_at_cents ?? 0) > base && !hasVariants && (
                  <span className="ml-2 font-normal text-neutral-400 line-through">
                    {formatMoney(product.compare_at_cents!)}
                  </span>
                )}
                {onSale && !hasVariants && (
                  <span className="ml-2 font-normal text-neutral-400 line-through">
                    {formatMoney(product.price_cents)}
                  </span>
                )}
              </p>
              {manifest ? (
                soldOut ? null : display.low_stock_threshold == null ? (
                  product.stock_quantity != null && product.stock_quantity <= 25 ? (
                    <div className="mt-1.5 w-40 max-w-full">
                      <LoadBar
                        value={product.stock_quantity}
                        max={25}
                        label={`Left ${product.stock_quantity}`}
                      />
                    </div>
                  ) : product.stock_quantity != null ? (
                    <p className="mt-0.5 text-xs text-neutral-500">{product.stock_quantity} on the dock</p>
                  ) : null
                ) : lowCount != null ? (
                  <div className="mt-1.5 w-40 max-w-full">
                    <LoadBar
                      value={lowCount}
                      max={Math.max(display.low_stock_threshold, 1)}
                      label={`Left ${lowCount}`}
                    />
                  </div>
                ) : null
              ) : soldOut ? (
                <p className="mt-0.5 text-xs font-semibold text-red-600">Sold out</p>
              ) : display.low_stock_threshold == null ? (
                product.stock_quantity != null ? (
                  <p className="mt-0.5 text-xs text-neutral-500">Only {product.stock_quantity} available</p>
                ) : null
              ) : lowCount != null ? (
                <p className="mt-0.5 text-xs text-neutral-500">Only {lowCount} left</p>
              ) : null}
              <ProductGoalBar
                product={product}
                sold={soldCount}
                accent={accent}
                manifest={manifest}
                className="mt-2 max-w-xs"
              />
              {inCart && (
                <p className="mt-1.5 text-xs font-bold" style={{ color: accent }}>
                  ✓ In cart: {formatMoney(subtotal)}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={soldOut}
              onClick={onQuickAdd}
              className={`px-4 py-2 text-sm font-semibold text-white disabled:opacity-40 ${manifest ? "mf-btn" : "rounded-lg"}`}
              style={{ backgroundColor: accent }}
            >
              {hasVariants && publishedVariants[0] ? `Add ${publishedVariants[0].name} — ${formatMoney(variantBasePrice(publishedVariants[0], now))}` : "Add to cart"}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function ProductDetail({
  product,
  now,
  accent,
  cardStyle,
  manifest,
  display,
  soldCount,
  qtyFor,
  onClose,
  onAdd,
}: {
  product: Product;
  now: Date;
  accent: string;
  cardStyle: React.CSSProperties;
  manifest: boolean;
  display: ResolvedProductDisplay;
  /** Units sold toward the product's Sold goal; undefined = counts unavailable, no bar. */
  soldCount?: number;
  qtyFor: (pid: string, v: string | null) => number;
  onClose: () => void;
  onAdd: (variantId: string | null, qty: number) => void;
}) {
  // Unpublished variants are not offered (P1-10): the picker, the
  // initial selection, and pricing all run over the published set.
  const publishedVariants = product.variants.filter(variantPublished);
  const hasVariants = publishedVariants.length > 0;
  const [variantId, setVariantId] = useState<string | null>(
    hasVariants
      ? (publishedVariants.find((v) => !variantOutOfStock(v)) ?? publishedVariants[0]).id
      : null,
  );
  const [qty, setQty] = useState(1);
  const variant = publishedVariants.find((v) => v.id === variantId) ?? null;
  const unit = unitPriceFor(product, variantId, qtyFor(product.id, variantId) + qty, now);
  const soldOut = product.stock_quantity === 0;
  const variantSoldOut = variant != null && variantOutOfStock(variant);
  /** Quantity cap for a variant: product stock, variant stock, MAX/ORDER. */
  function capFor(v: ProductVariant | null): number {
    return Math.min(
      product.stock_quantity ?? 999,
      v ? (variantStock(v) ?? 999) : 999,
      v?.max_per_order != null && v.max_per_order > 0 ? v.max_per_order : 999,
    );
  }
  const maxQty = capFor(variant);
  const lowCount = lowStockCount(product.stock_quantity, display.low_stock_threshold);
  const detailBase = effectiveBasePrice(product, now);
  const detailOnSale =
    product.sale_price_cents != null &&
    detailBase === product.sale_price_cents &&
    product.sale_price_cents < product.price_cents;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
      <button
        type="button"
        aria-label="Close product details"
        onClick={onClose}
        className="absolute inset-0 bg-black/40"
      />
      <div
        className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto bg-white text-neutral-900"
        style={cardStyle}
      >
        {manifest && <ProductStamps onSale={detailOnSale} stock={product.stock_quantity} />}
        {productImages(product).length > 0 ? (
          <ProductGallery
            images={productImages(product)}
            alt={product.name}
            className={`w-full overflow-hidden ${manifest ? "bg-[#DCEFFF]" : ""}`}
            imgClassName="max-h-64 w-full cursor-pointer object-cover"
          />
        ) : (
          <div className={`flex h-40 w-full items-center justify-center text-6xl ${manifest ? "bg-[#DCEFFF]" : "bg-neutral-100"}`}>📦</div>
        )}
        <div className="p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-xl font-bold leading-snug">
              {product.name}
              {product.label && (
                <span
                  className="ml-2 inline-block whitespace-nowrap rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold text-white"
                  style={{ backgroundColor: accent }}
                >
                  {product.label}
                </span>
              )}
              <ProductTagBadges product={product} accent={accent} show={display.show_tags} />
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 rounded-full border border-neutral-300 px-3 py-1 text-sm font-medium"
            >
              Close
            </button>
          </div>
          {product.category?.trim() && (
            <p className="mt-1 text-xs font-medium uppercase tracking-wide text-neutral-400">
              {product.category.trim()}
            </p>
          )}
          <ProductVolumeLine product={product} />
          {product.description && (
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-neutral-700">
              {product.description}
            </p>
          )}
          <ProductLinksList product={product} className="mt-2 flex flex-wrap gap-x-3 gap-y-1" />
          <ProductGoalBar
            product={product}
            sold={soldCount}
            accent={accent}
            manifest={manifest}
            className="mt-3 max-w-[320px]"
          />
          {hasVariants && (
            <div className="mt-4">
              <p className="text-sm font-medium">Option</p>
              {display.display_style === "dropdown" ? (
                <select
                  value={variantId ?? ""}
                  aria-label="Choose an option"
                  onChange={(e) => {
                    const next = publishedVariants.find((v) => v.id === e.target.value) ?? null;
                    setVariantId(next?.id ?? null);
                    setQty((q) => Math.max(1, Math.min(q, capFor(next))));
                  }}
                  className="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
                >
                  {publishedVariants.map((v) => (
                    <option key={v.id} value={v.id} disabled={variantOutOfStock(v)}>
                      {v.name} · {formatMoney(variantBasePrice(v, now))}
                      {variantStockSuffix(v, display.low_stock_threshold)}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  {publishedVariants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      disabled={variantOutOfStock(v)}
                      onClick={() => {
                        setVariantId(v.id);
                        setQty((q) => Math.max(1, Math.min(q, capFor(v))));
                      }}
                      className={`rounded-full px-3 py-1.5 text-sm font-medium disabled:opacity-40 ${manifest ? "mf-chip bg-[#FFF6E8]" : "border"}`}
                      style={
                        v.id === variantId
                          ? { backgroundColor: accent, borderColor: accent, color: "#fff" }
                          : undefined
                      }
                    >
                      {v.name} · {formatMoney(variantBasePrice(v, now))}
                      {variantSaleLive(v, now) && (
                        <span className="ml-1 line-through opacity-60">
                          {formatMoney(v.price_cents)}
                        </span>
                      )}
                      {variantStockSuffix(v, display.low_stock_threshold)}
                    </button>
                  ))}
                </div>
              )}
              {variant?.note?.trim() && (
                <p className="mt-2 text-xs text-neutral-500">{variant.note.trim()}</p>
              )}
              {variant && (variant.bulk_tiers ?? []).some((t) => t.min_qty > 0 && t.value > 0) && (
                <p className="mt-1 text-xs text-neutral-500">
                  Bulk:{" "}
                  {(variant.bulk_tiers ?? [])
                    .filter((t) => t.min_qty > 0 && t.value > 0)
                    .map((t) =>
                      t.kind === "percent"
                        ? `Buy ${t.min_qty} = ${t.value}% off`
                        : t.kind === "fixed_each"
                          ? `Buy ${t.min_qty} = ${formatMoney(t.value)} off each`
                          : `Buy ${t.min_qty} = ${formatMoney(t.value)} off the line`,
                    )
                    .join(" · ")}
                </p>
              )}
            </div>
          )}
          {product.pricing_tiers.length > 0 && (
            <p className="mt-3 text-sm text-neutral-500">
              Bulk pricing: {product.pricing_tiers.map((t) => pricingTierLabel(t)).join(" · ")}
            </p>
          )}
          {manifest ? (
            soldOut ? null : display.low_stock_threshold == null ? (
              product.stock_quantity != null && product.stock_quantity <= 25 ? (
                <div className="mt-3 max-w-xs">
                  <LoadBar
                    value={product.stock_quantity}
                    max={25}
                    label={`Left ${product.stock_quantity}`}
                  />
                </div>
              ) : product.stock_quantity != null ? (
                <p className="mt-3 text-sm text-neutral-500">{product.stock_quantity} on the dock</p>
              ) : null
            ) : lowCount != null ? (
              <div className="mt-3 max-w-xs">
                <LoadBar
                  value={lowCount}
                  max={Math.max(display.low_stock_threshold, 1)}
                  label={`Left ${lowCount}`}
                />
              </div>
            ) : null
          ) : soldOut ? (
            <p className="mt-3 text-sm font-semibold text-red-600">Sold out</p>
          ) : display.low_stock_threshold == null ? (
            product.stock_quantity != null ? (
              <p className="mt-3 text-sm text-neutral-500">Only {product.stock_quantity} available</p>
            ) : null
          ) : lowCount != null ? (
            <p className="mt-3 text-sm text-neutral-500">Only {lowCount} left</p>
          ) : null}
          <div className="mt-5 flex items-center justify-between gap-3">
            <QuantityControl
              qty={qty}
              max={maxQty}
              style={display.quantity_style}
              manifest={manifest}
              onQty={(q) => setQty(Math.max(1, q))}
              ariaLabel="Quantity"
            />
            <p className="text-lg font-bold" style={{ color: accent }}>
              {formatMoney(unit * qty)}
            </p>
          </div>
          <button
            type="button"
            disabled={soldOut || variantSoldOut}
            onClick={() => onAdd(variantId, qty)}
            className={`mt-4 w-full py-3 font-semibold text-white disabled:opacity-40 ${manifest ? "mf-btn" : "rounded-xl"}`}
            style={{ backgroundColor: accent }}
          >
            Add to cart
          </button>
          {variant && <p className="mt-2 text-center text-xs text-neutral-400">{variant.name}</p>}
        </div>
      </div>
    </div>
  );
}
