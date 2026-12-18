"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import CheckoutForm, { type PlacedDetails } from "@/components/CheckoutForm";
import { LoadBar, ManifestTitle, ProductStamps } from "@/components/Manifest";
import { PaymentMethodSummary, ProductGallery } from "@/components/form-ui";
import { priceOrder, type CartItemInput } from "@/lib/pricing";
import { isManifestTheme, MANIFEST, MANIFEST_CARD_STYLE } from "@/lib/themes";
import {
  effectiveBasePrice,
  formatMoney,
  formatOrderNumber,
  productImages,
  storeLayout,
  unitPriceFor,
  variantOutOfStock,
  variantStockSuffix,
  type EzForm,
  type Product,
  type Promotion,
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
}: {
  form: EzForm;
  products: Product[];
  shippingOptions: ShippingOption[];
  promotions: Promotion[];
  /**
   * Builder preview: browse and fill a cart exactly like a buyer, but the
   * cart stays in memory (never the buyer's localStorage cart for this
   * slug) and checkout renders with ordering disabled.
   */
  preview?: boolean;
}) {
  const theme = form.theme;
  const accent = theme.primary_color;
  const manifest = isManifestTheme(theme);
  const layout = storeLayout(form);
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
          const max = product.stock_quantity ?? 999;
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
    return products.filter((p) => {
      if (category && (p.category?.trim() || "") !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.description ?? "").toLowerCase().includes(q) ||
        (p.category ?? "").toLowerCase().includes(q)
      );
    });
  }, [products, category, query]);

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

  if (view === "placed") {
    return (
      <div className="bg-white p-5 text-neutral-900" style={cardStyle}>
        <p className="text-4xl">✅</p>
        <h2 className="mt-3 text-xl font-bold">Order placed</h2>
        {placedDetails?.orderNumber && (
          <p className="mt-1 text-lg font-bold" style={{ color: accent }}>
            Order {formatOrderNumber(placedDetails.orderNumber)}
          </p>
        )}
        <p className="mt-2 text-neutral-600">
          {form.settings?.success_message ||
            `Thanks, ${placedDetails?.buyerName.split(" ")[0] ?? "friend"}. Your order total is ${formatMoney(placedDetails?.totalCents ?? 0)}. The seller has been notified and will reach out about payment and delivery.`}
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
            <div className="mt-2 flex justify-between border-t border-neutral-200 pt-2 font-bold">
              <span>Total</span>
              <span>{formatMoney(placedDetails.totalCents)}</span>
            </div>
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

      {visible.length === 0 ? (
        <p className="bg-white p-5 text-neutral-900" style={cardStyle}>
          {products.length === 0
            ? "This store has no products yet."
            : "Nothing matches that search. Try a different category or term."}
        </p>
      ) : layout === "grid" ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          {visible.map((product) => (
            <StoreCard
              key={product.id}
              product={product}
              now={now}
              accent={accent}
              cardStyle={cardStyle}
              manifest={manifest}
              subtotal={priced.lines
                .filter((l) => l.product_id === product.id)
                .reduce((s, l) => s + l.line_total_cents, 0)}
              onOpen={() => setSelected(product)}
              onQuickAdd={() =>
                setLine(
                  product,
                  product.variants.length > 0 ? product.variants[0].id : null,
                  qtyFor(product.id, product.variants.length > 0 ? product.variants[0].id : null) + 1,
                )
              }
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
              subtotal={priced.lines
                .filter((l) => l.product_id === product.id)
                .reduce((s, l) => s + l.line_total_cents, 0)}
              onOpen={() => setSelected(product)}
              onQuickAdd={() =>
                setLine(
                  product,
                  product.variants.length > 0 ? product.variants[0].id : null,
                  qtyFor(product.id, product.variants.length > 0 ? product.variants[0].id : null) + 1,
                )
              }
            />
          ))}
        </div>
      )}

      <footer className="flex items-center justify-between pb-24 pt-8 text-xs opacity-70">
        <span>
          {theme.powered_by && (
            <>
              Powered by <span className="font-semibold">OrderForm</span>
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
                  const variantId =
                    product.variants.find((v) => v.name === line.variant_name)?.id ?? null;
                  const maxQty = product.stock_quantity ?? 999;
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
                          <button
                            type="button"
                            aria-label="Decrease quantity"
                            onClick={() => setLine(product, variantId, line.quantity - 1)}
                            className="h-7 w-7 rounded-full border border-neutral-300 text-sm font-bold hover:bg-neutral-100"
                          >
                            −
                          </button>
                          <span className="w-5 text-center text-sm font-semibold">{line.quantity}</span>
                          <button
                            type="button"
                            aria-label="Increase quantity"
                            disabled={line.quantity >= maxQty}
                            onClick={() => setLine(product, variantId, line.quantity + 1)}
                            className="h-7 w-7 rounded-full border border-neutral-300 text-sm font-bold hover:bg-neutral-100 disabled:opacity-40"
                          >
                            +
                          </button>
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
  subtotal,
  onOpen,
  onQuickAdd,
}: {
  product: Product;
  now: Date;
  accent: string;
  cardStyle: React.CSSProperties;
  manifest: boolean;
  subtotal: number;
  onOpen: () => void;
  onQuickAdd: () => void;
}) {
  const base = effectiveBasePrice(product, now);
  const onSale =
    product.sale_price_cents != null &&
    base === product.sale_price_cents &&
    product.sale_price_cents < product.price_cents;
  const soldOut = product.stock_quantity === 0;
  const fromPrice =
    product.variants.length > 0
      ? Math.min(...product.variants.map((v) => v.price_cents))
      : base;
  const images = productImages(product);
  const inCart = subtotal > 0;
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
            className="aspect-[4/3] w-full overflow-hidden"
            imgClassName="aspect-[4/3] w-full cursor-pointer object-cover"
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
                className="ml-2 rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold text-white"
                style={{ backgroundColor: accent }}
              >
                {product.label}
              </span>
            )}
          </h3>
          {product.category?.trim() && (
            <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-neutral-400">
              {product.category.trim()}
            </p>
          )}
          {product.description && (
            <p className="mt-0.5 line-clamp-2 text-sm text-neutral-500">{product.description}</p>
          )}
        </button>
        <div className={manifest ? "mf-tear mt-auto pt-3" : "mt-auto pt-2.5"}>
          <p className="font-semibold" style={{ color: accent }}>
            {product.variants.length > 0 && (
              <span className="mr-1 text-xs font-normal text-neutral-400">from</span>
            )}
            {formatMoney(fromPrice)}
            {(product.compare_at_cents ?? 0) > base && product.variants.length === 0 && (
              <span className="ml-2 font-normal text-neutral-400 line-through">
                {formatMoney(product.compare_at_cents!)}
              </span>
            )}
            {onSale && product.variants.length === 0 && (
              <span className="ml-2 font-normal text-neutral-400 line-through">
                {formatMoney(product.price_cents)}
              </span>
            )}
          </p>
          {manifest ? (
            soldOut ? null : product.stock_quantity != null && product.stock_quantity <= 25 ? (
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
          ) : soldOut ? (
            <p className="mt-0.5 text-xs font-semibold text-red-600">Sold out</p>
          ) : product.stock_quantity != null ? (
            <p className="mt-0.5 text-xs text-neutral-500">Only {product.stock_quantity} available</p>
          ) : null}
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
            {product.variants.length > 0 ? "Add (first option)" : "Add to cart"}
          </button>
        </div>
      </div>
    </article>
  );
}

/**
 * Stacked-layout catalog card: one wide row per product, image left and
 * details right, flowing down the page EZFormz-style. Clicking the image or
 * the name opens the same detail modal the grid uses; the Add button is the
 * same quick-add as the grid card.
 */
function StoreListCard({
  product,
  now,
  accent,
  cardStyle,
  manifest,
  subtotal,
  onOpen,
  onQuickAdd,
}: {
  product: Product;
  now: Date;
  accent: string;
  cardStyle: React.CSSProperties;
  manifest: boolean;
  subtotal: number;
  onOpen: () => void;
  onQuickAdd: () => void;
}) {
  const base = effectiveBasePrice(product, now);
  const onSale =
    product.sale_price_cents != null &&
    base === product.sale_price_cents &&
    product.sale_price_cents < product.price_cents;
  const soldOut = product.stock_quantity === 0;
  const fromPrice =
    product.variants.length > 0
      ? Math.min(...product.variants.map((v) => v.price_cents))
      : base;
  const images = productImages(product);
  const inCart = subtotal > 0;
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
                className="ml-2 rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold text-white"
                style={{ backgroundColor: accent }}
              >
                {product.label}
              </span>
            )}
          </h3>
          {product.category?.trim() && (
            <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-neutral-400">
              {product.category.trim()}
            </p>
          )}
          {product.description && (
            <p className="mt-0.5 line-clamp-2 text-sm text-neutral-500">{product.description}</p>
          )}
        </button>
        <div className={manifest ? "mf-tear mt-auto pt-3" : "mt-auto pt-2.5"}>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="font-semibold" style={{ color: accent }}>
                {product.variants.length > 0 && (
                  <span className="mr-1 text-xs font-normal text-neutral-400">from</span>
                )}
                {formatMoney(fromPrice)}
                {(product.compare_at_cents ?? 0) > base && product.variants.length === 0 && (
                  <span className="ml-2 font-normal text-neutral-400 line-through">
                    {formatMoney(product.compare_at_cents!)}
                  </span>
                )}
                {onSale && product.variants.length === 0 && (
                  <span className="ml-2 font-normal text-neutral-400 line-through">
                    {formatMoney(product.price_cents)}
                  </span>
                )}
              </p>
              {manifest ? (
                soldOut ? null : product.stock_quantity != null && product.stock_quantity <= 25 ? (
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
              ) : soldOut ? (
                <p className="mt-0.5 text-xs font-semibold text-red-600">Sold out</p>
              ) : product.stock_quantity != null ? (
                <p className="mt-0.5 text-xs text-neutral-500">Only {product.stock_quantity} available</p>
              ) : null}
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
              {product.variants.length > 0 ? "Add (first option)" : "Add to cart"}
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
  qtyFor,
  onClose,
  onAdd,
}: {
  product: Product;
  now: Date;
  accent: string;
  cardStyle: React.CSSProperties;
  manifest: boolean;
  qtyFor: (pid: string, v: string | null) => number;
  onClose: () => void;
  onAdd: (variantId: string | null, qty: number) => void;
}) {
  const hasVariants = product.variants.length > 0;
  const [variantId, setVariantId] = useState<string | null>(
    hasVariants
      ? (product.variants.find((v) => !variantOutOfStock(v)) ?? product.variants[0]).id
      : null,
  );
  const [qty, setQty] = useState(1);
  const variant = product.variants.find((v) => v.id === variantId) ?? null;
  const unit = unitPriceFor(product, variantId, qtyFor(product.id, variantId) + qty, now);
  const soldOut = product.stock_quantity === 0;
  const variantSoldOut = variant != null && variantOutOfStock(variant);
  const maxQty = Math.min(product.stock_quantity ?? 999, variant?.stock_quantity ?? 999);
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
                  className="ml-2 rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold text-white"
                  style={{ backgroundColor: accent }}
                >
                  {product.label}
                </span>
              )}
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
          {product.description && (
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-neutral-700">
              {product.description}
            </p>
          )}
          {hasVariants && (
            <div className="mt-4">
              <p className="text-sm font-medium">Option</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {product.variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    disabled={variantOutOfStock(v)}
                    onClick={() => {
                      setVariantId(v.id);
                      setQty((q) =>
                        Math.max(
                          1,
                          Math.min(
                            q,
                            Math.min(product.stock_quantity ?? 999, v.stock_quantity ?? 999),
                          ),
                        ),
                      );
                    }}
                    className={`rounded-full px-3 py-1.5 text-sm font-medium disabled:opacity-40 ${manifest ? "mf-chip bg-[#FFF6E8]" : "border"}`}
                    style={
                      v.id === variantId
                        ? { backgroundColor: accent, borderColor: accent, color: "#fff" }
                        : undefined
                    }
                  >
                    {v.name} · {formatMoney(v.price_cents)}
                    {variantStockSuffix(v)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {product.pricing_tiers.length > 0 && (
            <p className="mt-3 text-sm text-neutral-500">
              Bulk pricing: {product.pricing_tiers.map((t) => `${t.min_qty}+ at ${formatMoney(t.price_cents)} each`).join(" · ")}
            </p>
          )}
          {manifest ? (
            soldOut ? null : product.stock_quantity != null && product.stock_quantity <= 25 ? (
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
          ) : soldOut ? (
            <p className="mt-3 text-sm font-semibold text-red-600">Sold out</p>
          ) : product.stock_quantity != null ? (
            <p className="mt-3 text-sm text-neutral-500">Only {product.stock_quantity} available</p>
          ) : null}
          <div className="mt-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQty(Math.max(1, qty - 1))}
                className="h-9 w-9 rounded-full border border-neutral-300 text-lg font-bold hover:bg-neutral-100"
              >
                −
              </button>
              <span className="w-6 text-center font-semibold">{qty}</span>
              <button
                type="button"
                aria-label="Increase quantity"
                disabled={qty >= maxQty}
                onClick={() => setQty(qty + 1)}
                className="h-9 w-9 rounded-full border border-neutral-300 text-lg font-bold hover:bg-neutral-100 disabled:opacity-40"
              >
                +
              </button>
            </div>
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
