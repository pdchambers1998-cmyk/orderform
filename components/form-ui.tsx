"use client";

import { useCallback, useEffect, useState } from "react";
import { formatMoney, type PaymentMethod } from "@/lib/types";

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
}) {
  if (methods.length === 0) return null;
  const selected = methods.find((m) => m.id === selectedId) ?? null;
  return (
    <div className="mt-4" data-err="payment_method">
      <p className="text-sm font-medium">
        Payment method <span className="text-red-600">*</span>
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
            <span className="font-medium">{m.label}</span>
            {m.network && <span className="text-xs text-neutral-500">{m.network}</span>}
          </label>
        ))}
      </div>
      <FieldError message={methodError} />
      {selected && (
        <div className="mt-3 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-neutral-900">
          <p className="text-sm font-semibold">
            Pay with {selected.label}
            {selected.network && (
              <span className="ml-2 rounded-full bg-neutral-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                {selected.network}
              </span>
            )}
          </p>
          <div className="mt-2">
            <AddressCodeBox address={selected.address} />
          </div>
          {selected.instructions && (
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-neutral-600">
              {selected.instructions}
            </p>
          )}
          <p className="mt-3 text-base font-bold">
            Amount to pay {formatMoney(totalCents)}
          </p>
          {selected.verification_label && (
            <div className="mt-3" data-err="payment_verification">
              <label className="block text-sm font-medium">
                {selected.verification_label} <span className="text-red-600">*</span>
                <input
                  value={verification}
                  onChange={(e) => onVerification(e.target.value)}
                  className={inputCls}
                  placeholder={selected.verification_label}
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
 * screen, so the buyer can pay without going back: label, network, copyable
 * address, amount, and the reminder to include their verification info.
 */
export function PaymentMethodSummary({
  method,
  totalCents,
  verification,
}: {
  method: PaymentMethod;
  totalCents: number;
  verification?: string;
}) {
  return (
    <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-left text-neutral-900">
      <p className="text-sm font-semibold">
        Pay with {method.label}
        {method.network && (
          <span className="ml-2 rounded-full bg-neutral-900 px-2 py-0.5 text-[11px] font-semibold text-white">
            {method.network}
          </span>
        )}
      </p>
      <div className="mt-2">
        <AddressCodeBox address={method.address} />
      </div>
      {method.instructions && (
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-neutral-600">
          {method.instructions}
        </p>
      )}
      <p className="mt-3 text-base font-bold">Amount to pay {formatMoney(totalCents)}</p>
      {method.verification_label && (
        <p className="mt-1 text-sm text-neutral-600">
          Include your {method.verification_label}
          {verification ? (
            <>
              {" "}
              (<span className="font-mono">{verification}</span>)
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

  const openLightbox = useCallback(() => setLightbox(true), []);
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

  if (images.length === 0) return null;
  const arrowCls =
    "absolute top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-sm font-bold text-white hover:bg-black/75";

  return (
    <div className={`relative ${className ?? ""}`}>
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
              setIndex((safeIndex - 1 + images.length) % images.length);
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
              setIndex((safeIndex + 1) % images.length);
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
      {lightbox && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightbox(false)}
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
                  setIndex((safeIndex - 1 + images.length) % images.length);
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
                  setIndex((safeIndex + 1) % images.length);
                }}
                className="absolute right-4 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-xl font-bold text-white hover:bg-white/30"
              >
                ›
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setLightbox(false)}
            className="absolute right-4 top-4 rounded-full bg-white px-4 py-2 text-sm font-semibold text-neutral-900"
          >
            × Close
          </button>
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------- scroll buttons
/**
 * EZFormz-style floating scroll buttons, bottom-right: "Scroll to bottom"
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
