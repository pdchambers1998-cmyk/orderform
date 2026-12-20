"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  PAYMENT_LOGO_MARKS,
  agreementItemAnswerKey,
  formatMoney,
  paymentLogoFor,
  paymentMethodDisplayLabel,
  productLinks,
  productTags,
  verificationLabelFor,
  type Block,
  type PaymentMethod,
  type Product,
  type QuantityInputStyle,
} from "@/lib/types";
import { paymentStanding } from "@/lib/payment-verification";
import { COUNTDOWN_UNSET_TEXT, countdownParts } from "@/lib/countdown";
import { blockStyleCss } from "@/lib/block-style";
import { clampSliderValue, sliderAnswerValue, sliderSpec } from "@/lib/slider";
import { LoadBar } from "@/components/Manifest";
import { MANIFEST } from "@/lib/themes";
import { normalizePublicImageUrl } from "@/lib/image-url";
import {
  goalProducts,
  productSoldGoal,
  soldGoalProgress,
  type SoldCounts,
} from "@/lib/sold-goals";

/**
 * Shared building blocks for the public order forms (group-buy renderer and
 * storefront checkout): US state list, inline field errors, the structured
 * payment-method panel, product image galleries with a lightbox, and the
 * floating scroll buttons. Everything here is presentation only; pricing and
 * submission stay in the renderers and /api/submit.
 */

// --------------------------------------------------------------------- states
export const US_STATES: { code: string; name: string }[] = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"],
  ["CA", "California"], ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"],
  ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"], ["ID", "Idaho"],
  ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"],
  ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"], ["MD", "Maryland"],
  ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"],
  ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"],
  ["NH", "New Hampshire"], ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"],
  ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"],
  ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"], ["SC", "South Carolina"],
  ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"],
  ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"], ["WV", "West Virginia"],
  ["WI", "Wisconsin"], ["WY", "Wyoming"],
  ["DC", "District of Columbia"],
  ["AS", "American Samoa"], ["GU", "Guam"], ["MP", "Northern Mariana Islands"],
  ["PR", "Puerto Rico"], ["VI", "U.S. Virgin Islands"],
  ["AA", "Armed Forces Americas (AA)"], ["AE", "Armed Forces Europe (AE)"],
  ["AP", "Armed Forces Pacific (AP)"],
].map(([code, name]) => ({ code, name }));

// --------------------------------------------------------------------- errors
export function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p className="mt-1 text-sm font-medium text-red-600" role="alert">
      {message}
    </p>
  );
}

// ------------------------------------------------------------------ copy button
export function CopyButton({ text, className }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard API can be blocked (permissions/insecure context): fall
      // back to a throwaway textarea + execCommand.
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        // Nothing more we can do; the address stays visible to copy by hand.
      }
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }
  return (
    <button
      type="button"
      onClick={copy}
      className={
        className ??
        "shrink-0 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-700"
      }
    >
      {copied ? "Copied ✓" : "Copy"}
    </button>
  );
}

/** The mono code box with an address and a Copy button (used twice: the
 *  payment panel on the form and again on the confirmation screen). */
export function AddressCodeBox({ address, dark }: { address: string; dark?: boolean }) {
  return (
    <div
      className={`flex items-center gap-2 rounded-lg px-3 py-2 ${
        dark ? "bg-neutral-800" : "bg-neutral-100"
      }`}
    >
      <code className="min-w-0 flex-1 break-all font-mono text-sm">{address}</code>
      <CopyButton text={address} />
    </div>
  );
}

// ---------------------------------------------------------- payment methods UI
/**
 * The method's logo chip (P0-7): the resolved mark from the Logo dropdown
 * (Auto-match reads the type/label/network). Text glyphs only; no brand
 * image assets ship with the app. Renders nothing for "No logo".
 */
export function PaymentLogoChip({ method }: { method: PaymentMethod }) {
  const logo = paymentLogoFor(method);
  if (!logo) return null;
  const mark = PAYMENT_LOGO_MARKS[logo];
  // Decorative: the method's name sits right beside the chip as real
  // text, so the mark stays out of the accessibility tree and out of
  // text extraction (it used to duplicate the label: "Cash App Cash
  // App", LAUNCH-TEST-2026-12-18 #24).
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-neutral-900 px-1 text-[11px] font-bold text-white"
    >
      {mark.glyph}
    </span>
  );
}

/** The method's QR code image, when one is configured (P0-7). */
export function PaymentQrImage({ method }: { method: PaymentMethod }) {
  if (!method.qr_url?.trim()) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={method.qr_url}
      alt={`QR code for ${method.label || "this payment method"}`}
      className="mt-3 max-h-44 w-auto rounded-lg border border-neutral-200 bg-white p-1"
    />
  );
}

/**
 * Radio list of structured payment methods. Selecting one opens its panel:
 * network, copyable address, seller instructions, the live amount to pay,
 * and the method's verification field. Renders nothing when the form has no
 * structured methods (the free-text instructions block covers that case).
 */
export function PaymentMethodsPanel({
  methods,
  selectedId,
  onSelect,
  verification,
  onVerification,
  totalCents,
  accent,
  inputCls,
  methodError,
  verificationError,
  verificationRequired = true,
  payLater = false,
  adjustmentSummary,
}: {
  methods: PaymentMethod[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  verification: string;
  onVerification: (v: string) => void;
  totalCents: number;
  accent: string;
  inputCls: string;
  methodError?: string | null;
  verificationError?: string | null;
  /**
   * Whether the selected method's verification field is required. False for
   * screenshot-confirmation methods, where the proof upload carries the
   * requirement instead.
   */
  verificationRequired?: boolean;
  /**
   * "Request payment later" is on for this form (P0-7): the panel says
   * payment will be requested later and nothing here is required now.
   */
  payLater?: boolean;
  /** The selected method's adjustment line (P0-7), from the pricing engine. */
  adjustmentSummary?: string | null;
}) {
  if (methods.length === 0) return null;
  const selected = methods.find((m) => m.id === selectedId) ?? null;
  return (
    <div className="mt-4" data-err="payment_method">
      <p className="text-sm font-medium">
        Payment method <span style={{ color: accent }}>*</span>
      </p>
      <div className="mt-2 space-y-2">
        {methods.map((m) => (
          <label
            key={m.id}
            className="flex cursor-pointer items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm"
          >
            <input
              type="radio"
              name="payment-method"
              checked={selectedId === m.id}
              onChange={() => onSelect(m.id)}
              className="h-4 w-4"
              style={{ accentColor: accent }}
            />
            <PaymentLogoChip method={m} />
            <span className="font-medium">{paymentMethodDisplayLabel(m)}</span>
            {m.note && <span className="text-xs text-neutral-500">{m.note}</span>}
          </label>
        ))}
      </div>
      <FieldError message={methodError} />
      {selected && (
        <div className="mt-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-neutral-900">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <PaymentLogoChip method={selected} />
            Pay with {paymentMethodDisplayLabel(selected)}
          </p>
          {selected.note && (
            <p className="mt-1 text-sm font-medium text-neutral-700">{selected.note}</p>
          )}
          <div className="mt-2">
            <AddressCodeBox address={selected.address} />
          </div>
          <PaymentQrImage method={selected} />
          {selected.instructions && (
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-neutral-600">
              {selected.instructions}
            </p>
          )}
          {adjustmentSummary && (
            <p className="mt-3 text-sm font-medium text-neutral-700">{adjustmentSummary}</p>
          )}
          <p className="mt-3 text-base font-bold">
            Amount to pay {formatMoney(totalCents)}
          </p>
          {payLater && (
            <p className="mt-1 text-sm text-neutral-600">
              You can place your order now and pay later: the seller will request
              payment after your order is in.
            </p>
          )}
          {verificationLabelFor(selected) && (
            <div className="mt-3" data-err="payment_verification">
              <label className="block text-sm font-medium">
                {verificationLabelFor(selected)}{" "}
                {verificationRequired && <span style={{ color: accent }}>*</span>}
                <input
                  value={verification}
                  onChange={(e) => onVerification(e.target.value)}
                  className={inputCls}
                  placeholder={verificationLabelFor(selected)}
                />
              </label>
              {selected.verification_help && (
                <p className="mt-1 text-xs text-neutral-500">{selected.verification_help}</p>
              )}
              <FieldError message={verificationError} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Read-only copy of the chosen method's payment panel for the confirmation
 * screen. The framing follows what was actually collected at submit
 * (FIXES.md fix 2): an order cannot be submitted until its payment
 * verification has been provided (the TXID for crypto, the payment
 * screenshot for Venmo / Cash App / Zelle / PayPal), so when either is
 * on the order the panel is a record of that payment - the value shown
 * only as "you submitted", the seller confirming shortly - and never
 * another request to pay. When nothing was collected, the panel keeps
 * its payable-from layout: under "Request payment later" the payment
 * is still to come, and for a method that collects nothing at submit
 * it genuinely remains open.
 */
export function PaymentMethodSummary({
  method,
  totalCents,
  verification,
  proofSubmitted = false,
  payLater = false,
  adjustmentSummary,
}: {
  method: PaymentMethod;
  totalCents: number;
  verification?: string;
  /** A payment-proof screenshot was uploaded with the order (Fix 2). */
  proofSubmitted?: boolean;
  /** "Request payment later" was on (P0-7): payment is still outstanding. */
  payLater?: boolean;
  /** The method's adjustment line (P0-7), from the pricing engine. */
  adjustmentSummary?: string | null;
}) {
  const standing = paymentStanding({
    verification,
    proofSubmitted,
    paymentDue: payLater && !verification?.trim() && !proofSubmitted,
  });
  if (standing === "submitted") {
    const recordLabel = method.verification_label?.trim() || "TXID";
    return (
      <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-left text-neutral-900">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <PaymentLogoChip method={method} />
          Paid with {paymentMethodDisplayLabel(method)}
        </p>
        {adjustmentSummary && (
          <p className="mt-3 text-sm font-medium text-neutral-700">{adjustmentSummary}</p>
        )}
        <p className="mt-3 text-base font-bold">Total {formatMoney(totalCents)}</p>
        {verification?.trim() && (
          <p className="mt-1 text-sm text-neutral-600 [overflow-wrap:anywhere]">
            {recordLabel} you submitted:{" "}
            <span className="font-mono break-all">{verification.trim()}</span>
          </p>
        )}
        {proofSubmitted && (
          <p className="mt-1 text-sm text-neutral-600">
            Your payment screenshot is attached to your order.
          </p>
        )}
        <p className="mt-1 text-sm text-neutral-600">
          The seller will confirm your payment shortly.
        </p>
      </div>
    );
  }
  return (
    <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-left text-neutral-900">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <PaymentLogoChip method={method} />
        Pay with {paymentMethodDisplayLabel(method)}
      </p>
      {method.note && (
        <p className="mt-1 text-sm font-medium text-neutral-700">{method.note}</p>
      )}
      <div className="mt-2">
        <AddressCodeBox address={method.address} />
      </div>
      <PaymentQrImage method={method} />
      {method.instructions && (
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-neutral-600">
          {method.instructions}
        </p>
      )}
      {adjustmentSummary && (
        <p className="mt-3 text-sm font-medium text-neutral-700">{adjustmentSummary}</p>
      )}
      <p className="mt-3 text-base font-bold">Amount to pay {formatMoney(totalCents)}</p>
      {payLater && (
        <p className="mt-1 text-sm text-neutral-600">
          Payment will be requested later. The seller will reach out when it is time to pay.
        </p>
      )}
      {verificationLabelFor(method) && (
        <p className="mt-1 text-sm text-neutral-600 [overflow-wrap:anywhere]">
          Include your {verificationLabelFor(method)}
          {verification ? (
            <>
              {" "}
              (<span className="font-mono break-all">{verification}</span>)
            </>
          ) : null}{" "}
          with your payment so the seller can match it to this order.
        </p>
      )}
    </div>
  );
}

// --------------------------------------------------------------- image gallery
/**
 * Product image gallery: cover image, prev/next arrows and dot indicators
 * when there are 2+ images, and a lightbox on click. Purely visual: it holds
 * no cart state, so closing the lightbox preserves every selection.
 */
export function ProductGallery({
  images,
  alt,
  className,
  imgClassName,
  onImageClick,
}: {
  images: string[];
  alt: string;
  className?: string;
  imgClassName?: string;
  onImageClick?: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  const safeIndex = Math.min(index, Math.max(0, images.length - 1));
  const multiple = images.length > 1;

  const goPrev = useCallback(
    () => setIndex((i) => (Math.min(i, images.length - 1) - 1 + images.length) % images.length),
    [images.length],
  );
  const goNext = useCallback(
    () => setIndex((i) => (Math.min(i, images.length - 1) + 1) % images.length),
    [images.length],
  );

  // Touch swipe (card gallery and lightbox share these handlers): a
  // horizontal drag past the threshold steps the gallery. The timestamp lets
  // the lightbox ignore the click a swipe leaves behind, so swiping across
  // the backdrop does not also close the viewer.
  const touchX = useRef<number | null>(null);
  const swipedAt = useRef(0);
  function onTouchStart(e: React.TouchEvent) {
    touchX.current = e.touches[0].clientX;
  }
  function onTouchEnd(e: React.TouchEvent) {
    if (touchX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (!multiple || Math.abs(dx) < 40) return;
    swipedAt.current = Date.now();
    if (dx < 0) goNext();
    else goPrev();
  }

  const openLightbox = useCallback(() => setLightbox(true), []);
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(false);
      else if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "ArrowRight") goNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox, goPrev, goNext]);

  if (images.length === 0) return null;
  const arrowCls =
    "absolute top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-sm font-bold text-white hover:bg-black/75";

  return (
    <div className={`relative ${className ?? ""}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={images[safeIndex]}
        alt={alt}
        className={imgClassName ?? "h-full w-full object-cover"}
        onClick={() => (onImageClick ? onImageClick() : openLightbox())}
      />
      {multiple && (
        <>
          <button
            type="button"
            aria-label="Previous image"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            className={`${arrowCls} left-1.5`}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next image"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            className={`${arrowCls} right-1.5`}
          >
            ›
          </button>
          <div className="absolute bottom-1.5 left-1/2 flex -translate-x-1/2 gap-1">
            {images.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Image ${i + 1}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setIndex(i);
                }}
                className={`h-1.5 w-1.5 rounded-full ${i === safeIndex ? "bg-white" : "bg-white/50"}`}
              />
            ))}
          </div>
        </>
      )}
      {lightbox &&
        createPortal(
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            // A swipe that just stepped the gallery also produces a click;
            // do not let it close the viewer.
            if (Date.now() - swipedAt.current < 350) return;
            setLightbox(false);
          }}
          onTouchStart={(e) => {
            e.stopPropagation();
            onTouchStart(e);
          }}
          onTouchEnd={(e) => {
            e.stopPropagation();
            onTouchEnd(e);
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={images[safeIndex]}
            alt={alt}
            className="max-h-[88vh] max-w-full rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          {multiple && (
            <>
              <button
                type="button"
                aria-label="Previous image"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                className="absolute left-4 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-xl font-bold text-white hover:bg-white/30"
              >
                ‹
              </button>
              <button
                type="button"
                aria-label="Next image"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                className="absolute right-4 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-xl font-bold text-white hover:bg-white/30"
              >
                ›
              </button>
              <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 gap-1.5">
                {images.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-label={`Image ${i + 1}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setIndex(i);
                    }}
                    className={`h-2 w-2 rounded-full ${i === safeIndex ? "bg-white" : "bg-white/40"}`}
                  />
                ))}
              </div>
            </>
          )}
          <button
            type="button"
            onClick={() => setLightbox(false)}
            className="absolute right-4 top-4 rounded-full bg-white px-4 py-2 text-sm font-semibold text-neutral-900"
          >
            × Close
          </button>
        </div>,
        document.body,
      )}
    </div>
  );
}

// ------------------------------------------------- product display (P1-10)
/**
 * The Dropdown preset quantity choices (audit §4, Quantity Input Style):
 * every unit up to 10, then the round presets, capped at the line's max;
 * the current quantity is always present so a stored cart never shows a
 * value the select cannot represent.
 */
export function quantityPresets(max: number, current: number): number[] {
  const cap = Math.max(0, Math.floor(max));
  const values = new Set<number>();
  for (let n = 0; n <= Math.min(10, cap); n++) values.add(n);
  for (const n of [15, 20, 25, 30, 40, 50, 75, 100]) {
    if (n <= cap) values.add(n);
  }
  if (current > 0 && current <= cap) values.add(current);
  return [...values].sort((a, b) => a - b);
}

/**
 * The one quantity control for buyer surfaces (P1-10): the form's
 * Quantity Input Style picks the Number Input stepper or the Dropdown
 * preset select. `max` already folds in stock and MAX/ORDER caps; both
 * styles clamp to it.
 */
export function QuantityControl({
  qty,
  max,
  style,
  onQty,
  manifest = false,
  small = false,
  ariaLabel = "Quantity",
}: {
  qty: number;
  max: number;
  style: QuantityInputStyle;
  onQty: (q: number) => void;
  manifest?: boolean;
  small?: boolean;
  ariaLabel?: string;
}) {
  if (style === "dropdown") {
    return (
      <select
        aria-label={ariaLabel}
        value={qty}
        onChange={(e) => onQty(Math.min(max, Math.max(0, Number(e.target.value))))}
        className={`rounded-lg border border-neutral-300 bg-white px-2 text-sm font-medium text-neutral-900 ${
          small ? "py-1" : "py-2"
        }`}
      >
        {quantityPresets(max, qty).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    );
  }
  const btn = small ? "h-7 w-7 text-sm" : "h-9 w-9 text-lg";
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        aria-label="Decrease quantity"
        onClick={() => onQty(Math.max(0, qty - 1))}
        className={`${btn} rounded-full font-bold hover:bg-neutral-100 ${
          manifest ? "mf-chip bg-[#FFF6E8]" : "border border-neutral-300"
        }`}
      >
        −
      </button>
      <span className={`${small ? "w-5 text-sm" : "w-6"} text-center font-semibold`}>
        {qty}
      </span>
      <button
        type="button"
        aria-label="Increase quantity"
        disabled={qty >= max}
        onClick={() => onQty(Math.min(max, qty + 1))}
        className={`${btn} rounded-full font-bold hover:bg-neutral-100 disabled:opacity-40 ${
          manifest ? "mf-chip bg-[#FFF6E8]" : "border border-neutral-300"
        }`}
      >
        +
      </button>
    </div>
  );
}

/**
 * Tag badges for a product (P1-10), rendered beside the product label.
 * Each pill is inline-block + whitespace-nowrap (FIXES.md fix 4): a
 * plain inline span can line-break mid-pill ("Best" / "Seller") and
 * clip at the card edge; as atomic boxes the pills wrap whole onto
 * the next line when the title row runs out of room.
 */
export function ProductTagBadges({
  product,
  accent,
  show = true,
}: {
  product: Product;
  accent: string;
  /** Tags tab (builder rebuild): the booth's "show product tags" toggle. */
  show?: boolean;
}) {
  const tags = productTags(product);
  if (!show || tags.length === 0) return null;
  return (
    <>
      {tags.map((t) => (
        <span
          key={t}
          className="ml-2 inline-block shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 align-middle text-[11px] font-semibold text-white"
          style={{ backgroundColor: accent }}
        >
          {t}
        </span>
      ))}
    </>
  );
}

/**
 * Category heading as a full-width accent bar (Specimen fix round):
 * the form's brand color, white uppercase semibold text, comfortable
 * padding, so a category reads as a distinct colored section divider
 * instead of plain muted text. The default renders an <h3> (the list
 * layout's group headings); `plain` renders a <p> at a smaller size
 * for the store cards' per-card category label, same bar styling.
 */
export function CategoryBar({
  label,
  accent,
  plain = false,
  className,
  collapsible = false,
  collapsed = false,
  onToggle,
}: {
  label: string;
  accent: string;
  plain?: boolean;
  className?: string;
  collapsible?: boolean;
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  const cls = plain
    ? `block w-full px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-white ${className ?? ""}`
    : `block w-full px-3 py-2 text-sm font-semibold uppercase tracking-wide text-white ${className ?? ""}`;
  if (collapsible && !plain) {
    return (
      <h3 className={cls} style={{ backgroundColor: accent }}>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <span>{label}</span>
          <span aria-hidden="true">{collapsed ? "▸" : "▾"}</span>
        </button>
      </h3>
    );
  }
  return plain ? (
    <p className={cls} style={{ backgroundColor: accent }}>
      {label}
    </p>
  ) : (
    <h3 className={cls} style={{ backgroundColor: accent }}>
      {label}
    </h3>
  );
}

/**
 * Prominent on-hand inventory chip for product cards (Specimen fix
 * round): a bold bordered "ON HAND · N" element in the form's brand
 * color, replacing the small muted "Only N available" line so the
 * count is unmissable on the card. The count comes from
 * cardStockCount() in lib/types: null renders nothing (stock
 * untracked, or hidden by the form's low-stock display threshold);
 * 0 renders the sold-out treatment in red.
 */
export function InventoryChip({
  count,
  accent,
  className,
}: {
  count: number | null;
  accent: string;
  className?: string;
}) {
  if (count == null) return null;
  if (count <= 0) {
    return (
      <p
        className={`inline-block rounded-md border-2 border-red-600 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-red-600 ${className ?? ""}`}
      >
        Sold out
      </p>
    );
  }
  return (
    <p
      className={`inline-block rounded-md border-2 px-2.5 py-1 text-xs font-bold uppercase tracking-wide ${className ?? ""}`}
      style={{ borderColor: accent, color: accent }}
    >
      On hand · {count}
    </p>
  );
}

/** The product's Volume/Size line (P1-10), or nothing when unset. */
export function ProductVolumeLine({ product }: { product: Product }) {
  const volume = product.volume_size?.trim();
  if (!volume) return null;
  return <p className="mt-0.5 text-xs font-medium text-neutral-500">{volume}</p>;
}

/**
 * The per-product Sold goal bar (audit section 3, effect row 15):
 * rendered inside a product card when the product has a goal AND the
 * page could load sold counts. `sold` undefined = counts unavailable
 * (the product_sold_counts migration has not run, or an older
 * deployment) and the bar hides entirely, so booths render exactly as
 * before until the feature is live end to end.
 */
export function ProductGoalBar({
  product,
  sold,
  accent,
  manifest,
  showName = false,
  className = "",
}: {
  product: Product;
  sold?: number;
  accent: string;
  manifest: boolean;
  /** The MOQ Progress section names each product; a card does not need to. */
  showName?: boolean;
  className?: string;
}) {
  const goal = productSoldGoal(product);
  if (goal == null || sold == null) return null;
  const progress = soldGoalProgress(sold, goal);
  if (manifest) {
    return (
      <div className={className}>
        {showName && (
          <p className="text-sm font-semibold" style={{ color: MANIFEST.ink }}>
            {product.name}
          </p>
        )}
        <div className={showName ? "mt-1" : undefined}>
          <LoadBar
            value={progress.sold}
            max={goal}
            label={`Sold ${progress.sold} / ${goal}`}
            met={progress.met}
          />
        </div>
      </div>
    );
  }
  return (
    <div className={className}>
      <div className="flex justify-between gap-2 text-xs font-medium">
        <span className="min-w-0 truncate">{showName ? product.name : "Group buy goal"}</span>
        <span className="shrink-0">
          {progress.sold} / {goal} sold
        </span>
      </div>
      <div
        className="mt-1 h-2.5 overflow-hidden rounded-full bg-neutral-200"
        role="progressbar"
        aria-valuenow={progress.sold}
        aria-valuemin={0}
        aria-valuemax={goal}
        aria-label={`Sold ${progress.sold} of ${goal}`}
      >
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${progress.pct}%`, backgroundColor: accent }}
        />
      </div>
      {progress.met && (
        <p className="mt-1 text-xs font-semibold text-emerald-700">Goal reached</p>
      )}
    </div>
  );
}

/**
 * The MOQ Progress block's per-product section (audit effect rows
 * 15-16): title + helper text + one bar per goal product. Renders
 * nothing when no product has a goal or counts are unavailable: the
 * block alone then has no public effect, as in the reference.
 */
export function SoldGoalSection({
  products,
  soldCounts,
  accent,
  manifest,
  heading,
  helperText,
}: {
  products: Product[];
  soldCounts?: SoldCounts | null;
  accent: string;
  manifest: boolean;
  heading: string;
  helperText?: string;
}) {
  if (!soldCounts) return null;
  const goals = goalProducts(products);
  if (goals.length === 0) return null;
  return (
    <div>
      <p className="text-sm font-semibold">{heading}</p>
      {helperText && <p className="mt-1 text-xs text-neutral-500">{helperText}</p>}
      <div className="mt-3 space-y-3">
        {goals.map((p) => (
          <ProductGoalBar
            key={p.id}
            product={p}
            sold={soldCounts[p.id] ?? 0}
            accent={accent}
            manifest={manifest}
            showName
          />
        ))}
      </div>
    </div>
  );
}

/** The product's outbound Links (P1-10), each opening in a new tab. */
export function ProductLinksList({
  product,
  className = "mt-1.5 flex flex-wrap gap-x-3 gap-y-1",
}: {
  product: Product;
  className?: string;
}) {
  const links = productLinks(product);
  if (links.length === 0) return null;
  return (
    <p className={className}>
      {links.map((url) => {
        let host = url;
        try {
          host = new URL(url).hostname.replace(/^www\./, "");
        } catch {
          // A non-URL string still renders as its own link text.
        }
        return (
          <a
            key={url}
            href={url}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-emerald-700 underline"
          >
            🔗 {host}
          </a>
        );
      })}
    </p>
  );
}

// ------------------------------------------------------------ proof upload
export const PROOF_TYPES_LINE = "JPG, PNG, GIF, WebP, HEIC, or HEIF (max 25MB)";
export const PROOF_ACCEPT = "image/*,application/pdf,.heic,.heif";

/**
 * reference-style payment-proof upload card: a dashed drag-and-drop zone with
 * the accepted-types line, a drag-over highlight, and after a successful
 * upload a success row naming the file with a remove/replace option. The
 * actual upload goes through the renderer's /api/upload-proof call; this
 * component only owns the zone's look and drag state.
 */
export function ProofUpload({
  fileName,
  uploading,
  onFile,
  onRemove,
  accent,
  typesLine = PROOF_TYPES_LINE,
  accept = PROOF_ACCEPT,
}: {
  /** Name of the uploaded file, non-null once an upload has succeeded. */
  fileName: string | null;
  uploading: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
  accent?: string;
  /** Accepted-types caption; the File Upload field passes its own line. */
  typesLine?: string;
  accept?: string;
}) {
  const [dragOver, setDragOver] = useState(false);

  if (fileName) {
    return (
      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border-2 border-emerald-500 bg-emerald-50 px-4 py-3">
        <p className="flex min-w-0 items-center gap-2 text-sm font-medium text-emerald-900">
          <span aria-hidden="true">✅</span>
          <span className="truncate">{fileName}</span>
        </p>
        <button
          type="button"
          onClick={onRemove}
          className="shrink-0 text-sm font-semibold text-red-600 underline"
        >
          Remove
        </button>
      </div>
    );
  }

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) onFile(f);
      }}
      className={`mt-3 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
        dragOver
          ? "border-neutral-900 bg-neutral-100"
          : "border-neutral-300 bg-neutral-50 hover:border-neutral-400 hover:bg-neutral-100"
      }`}
      style={dragOver && accent ? { borderColor: accent } : undefined}
    >
      <span className="text-3xl" aria-hidden="true">
        📷
      </span>
      <span className="mt-2 text-sm font-semibold text-neutral-800">
        {uploading ? "Uploading..." : "Click or drag to upload"}
      </span>
      <span className="mt-1 text-xs text-neutral-500">{typesLine}</span>
      <input
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </label>
  );
}

// ------------------------------------------------- P1-9 field components
/**
 * Countdown Timer block (P1-9): four boxes, Days / Hours / Minutes /
 * Seconds, ticking once a second toward the target instant computed by
 * lib/countdown.ts. An unset target renders exactly the audit's unset
 * text; an expired timer renders zeros. `now` starts at mount time on
 * both server and client renders (the component is only ever rendered
 * client-side in the buyer forms), and the first tick aligns it.
 */
export function CountdownBlock({
  title,
  text,
  targetMs,
}: {
  title?: string;
  text?: string;
  /** Target instant from countdownTargetMs(); null = unset. */
  targetMs: number | null;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (targetMs == null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [targetMs]);

  if (targetMs == null) {
    return (
      <div>
        {title && <h2 className="font-semibold">{title}</h2>}
        {text && <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-neutral-700">{text}</p>}
        <p className="mt-2 text-sm text-neutral-600">{COUNTDOWN_UNSET_TEXT}</p>
      </div>
    );
  }
  const parts = countdownParts(targetMs, now);
  const boxes: { value: number; label: string }[] = [
    { value: parts.days, label: "Days" },
    { value: parts.hours, label: "Hours" },
    { value: parts.minutes, label: "Minutes" },
    { value: parts.seconds, label: "Seconds" },
  ];
  return (
    <div>
      {title && <h2 className="font-semibold">{title}</h2>}
      {text && <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-neutral-700">{text}</p>}
      <div className="mt-3 flex gap-2" role="timer" aria-label="Countdown">
        {boxes.map((b) => (
          <div
            key={b.label}
            className="min-w-16 flex-1 rounded-xl border border-neutral-200 bg-neutral-50 px-2 py-3 text-center"
          >
            <div className="text-2xl font-bold tabular-nums">
              {b.label === "Days" ? String(b.value) : String(b.value).padStart(2, "0")}
            </div>
            <div className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              {b.label}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Rating field (P1-9): five stars, click to pick 1-5, click the current
 * value again to clear. The value rides in answers as "1".."5" (or ""
 * when cleared), like every other field.
 */
export function RatingInput({
  value,
  onChange,
  accent,
}: {
  value: number; // 0 = no rating
  onChange: (v: number) => void;
  accent?: string;
}) {
  return (
    <div className="mt-1 flex gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => {
        const filled = n <= value;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
            onClick={() => onChange(value === n ? 0 : n)}
            className="text-3xl leading-none transition-transform hover:scale-110"
            style={filled && accent ? { color: accent } : undefined}
          >
            <span className={filled ? "text-amber-500" : "text-neutral-300"}>{filled ? "★" : "☆"}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The Price field's fixed helper line (audit §3, verbatim). */
export const PRICE_REFERENCE_NOTE =
  "Reference amount only - does not add to the order total or Profit & Loss";

// ------------------------------------------------- tranche-2 field inputs
/**
 * Slider field (P1-9 tranche 2): a range input on the shared spec
 * (lib/slider.ts). The displayed value is the buyer's pick or the
 * configured start; moving the thumb records the snapped, clamped
 * number string. The current value shows when the seller left the
 * show-value toggle on (the default).
 */
export function SliderInput({
  block,
  value,
  onChange,
  accent,
}: {
  block: Block;
  value: string | undefined;
  onChange: (v: string) => void;
  accent?: string;
}) {
  const spec = sliderSpec(block);
  const current = sliderAnswerValue(block, value);
  return (
    <div className="mt-1">
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={spec.min}
          max={spec.max}
          step={spec.step}
          value={current}
          onChange={(e) => onChange(String(clampSliderValue(spec, Number(e.target.value))))}
          className="w-full"
          style={accent ? { accentColor: accent } : undefined}
          aria-label={block.label || "Slider"}
        />
        {spec.showValue && (
          <span className="min-w-12 text-right text-sm font-semibold tabular-nums">
            {current}
          </span>
        )}
      </div>
      <div className="mt-0.5 flex justify-between text-[11px] text-neutral-400">
        <span>{spec.min}</span>
        <span>{spec.max}</span>
      </div>
    </div>
  );
}

/**
 * Image Choice field (P1-9 tranche 2): options as image cards. The
 * recorded answer is the option LABEL (a string, or a list when the
 * block allows multiple picks), so orders stay readable on their own.
 */
export function ImageChoiceInput({
  block,
  value,
  onChange,
  accent,
}: {
  block: Block;
  value: string | string[] | undefined;
  onChange: (v: string | string[]) => void;
  accent?: string;
}) {
  const multi = Boolean(block.allow_multiple);
  const selected = Array.isArray(value) ? value : value ? [value] : [];
  function pick(label: string) {
    if (!multi) {
      onChange(label);
      return;
    }
    onChange(
      selected.includes(label)
        ? selected.filter((x) => x !== label)
        : [...selected, label],
    );
  }
  return (
    <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3" role={multi ? "group" : "radiogroup"} aria-label={block.label || "Image choice"}>
      {(block.image_options ?? []).map((opt) => {
        const isPicked = selected.includes(opt.label);
        return (
          <button
            key={opt.label}
            type="button"
            role={multi ? undefined : "radio"}
            aria-checked={multi ? undefined : isPicked}
            aria-pressed={multi ? isPicked : undefined}
            onClick={() => pick(opt.label)}
            className="overflow-hidden rounded-xl border-2 bg-white text-left transition-shadow"
            style={{
              borderColor: isPicked ? (accent ?? "#0e7a4f") : "rgba(0,0,0,0.12)",
              boxShadow: isPicked ? `0 0 0 1px ${accent ?? "#0e7a4f"}` : undefined,
            }}
          >
            {opt.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={normalizePublicImageUrl(opt.image_url)} alt="" className="h-24 w-full object-cover" />
            ) : (
              <span className="flex h-24 w-full items-center justify-center bg-neutral-100 text-2xl">🖼️</span>
            )}
            <span className="flex items-center justify-between gap-2 px-2.5 py-2 text-sm font-medium">
              {opt.label}
              {isPicked && <span aria-hidden="true">✓</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Agreement block (P1-9 tranche 2): a heading plus separately styled
 * items, each with its own required consent checkbox. The renderer owns
 * the answers state; this component reports item toggles and renders
 * each item's checked state from the per-item answer keys.
 */
export function AgreementSection({
  block,
  answers,
  onToggle,
  accent,
  cardCls,
  cardStyle,
  error,
}: {
  block: Block;
  answers: Record<string, string | string[]>;
  onToggle: (itemId: string, checked: boolean) => void;
  accent?: string;
  cardCls: string;
  cardStyle: React.CSSProperties;
  error?: string;
}) {
  const items = block.agreement_items ?? [];
  return (
    <section
      className={cardCls}
      style={{ ...cardStyle, ...blockStyleCss(block.style) }}
      data-err={block.id}
    >
      {(block.heading || block.label) && (
        <h2 className="font-semibold">{block.heading || block.label}</h2>
      )}
      <div className="mt-3 space-y-2">
        {items.map((item) => {
          const checked = answers[agreementItemAnswerKey(block.id, item.id)] === "yes";
          return (
            <label
              key={item.id}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-neutral-200 px-3 py-2.5 text-sm"
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => onToggle(item.id, e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0"
                style={accent ? { accentColor: accent } : undefined}
              />
              <span className="whitespace-pre-wrap leading-6">
                {item.text}
                {item.required && <span style={{ color: accent ?? "#dc2626" }}> *</span>}
              </span>
            </label>
          );
        })}
      </div>
      <FieldError message={error} />
    </section>
  );
}

// ------------------------------------------------ tranche-2 display blocks
/** Heading block: display text on the shared STYLE panel. Bare, no card. */
export function HeadingSection({ block }: { block: Block }) {
  if (!block.heading && !block.text) return null;
  return (
    <div style={blockStyleCss(block.style)}>
      {block.heading && <h2 className="text-xl font-bold tracking-tight">{block.heading}</h2>}
      {block.text && <p className="mt-1 whitespace-pre-wrap text-sm leading-6 opacity-80">{block.text}</p>}
    </div>
  );
}

/** Hyperlink block: a text link or an accent button; always a new tab. */
export function HyperlinkSection({ block, accent }: { block: Block; accent?: string }) {
  const url = block.link_url?.trim();
  if (!url) return null;
  const text = block.link_text?.trim() || url;
  if (block.link_style === "button") {
    return (
      <div style={blockStyleCss(block.style)}>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block rounded-xl px-5 py-2.5 font-semibold text-white"
          style={{ backgroundColor: accent ?? "#0e7a4f" }}
        >
          {text}
        </a>
      </div>
    );
  }
  return (
    <div style={blockStyleCss(block.style)}>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium underline"
        style={accent ? { color: accent } : undefined}
      >
        {text}
      </a>
    </div>
  );
}

/** Divider block: a plain rule. */
export function DividerSection({ block }: { block: Block }) {
  return (
    <div style={blockStyleCss(block.style)}>
      <hr className="border-neutral-300" />
    </div>
  );
}

/** Image block: the seller's image (upload or URL) with its alt text. */
export function ImageSection({ block }: { block: Block }) {
  if (!block.image_url) return null;
  return (
    <div style={blockStyleCss(block.style)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={normalizePublicImageUrl(block.image_url)} alt={block.alt_text ?? ""} className="w-full rounded-2xl object-cover" />
    </div>
  );
}

/**
 * Section block: a titled grouping header in the block flow (title +
 * optional description + STYLE). The audit never opened this block's
 * settings, so this is deliberately all it is: OrderForm blocks are a
 * flat list, so a section marks where a group starts rather than
 * containing the blocks after it.
 */
export function SectionHeader({
  block,
  cardCls,
  cardStyle,
}: {
  block: Block;
  cardCls: string;
  cardStyle: React.CSSProperties;
}) {
  if (!block.heading && !block.text) return null;
  return (
    <section className={cardCls} style={{ ...cardStyle, ...blockStyleCss(block.style) }}>
      {block.heading && <h2 className="font-semibold">{block.heading}</h2>}
      {block.text && (
        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-neutral-700">{block.text}</p>
      )}
    </section>
  );
}

// -------------------------------------------------------------- scroll buttons
/**
 * reference-style floating scroll buttons, bottom-right: "Scroll to bottom"
 * while there is more below, "Back to top" once the buyer has scrolled.
 * Mid-page both can show. Smooth scrolling throughout.
 */
export function ScrollButtons() {
  const [showDown, setShowDown] = useState(false);
  const [showUp, setShowUp] = useState(false);

  useEffect(() => {
    function onScroll() {
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setShowUp(y > 160);
      setShowDown(max - y > 160);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  if (!showDown && !showUp) return null;
  const btnCls =
    "flex h-11 w-11 items-center justify-center rounded-full bg-neutral-900 text-lg font-bold text-white shadow-lg hover:bg-neutral-700";
  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col gap-2">
      {showUp && (
        <button
          type="button"
          aria-label="Back to top"
          title="Back to top"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className={btnCls}
        >
          ↑
        </button>
      )}
      {showDown && (
        <button
          type="button"
          aria-label="Scroll to bottom"
          title="Scroll to bottom"
          onClick={() =>
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" })
          }
          className={btnCls}
        >
          ↓
        </button>
      )}
    </div>
  );
}
