"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  paymentAdjustmentCents,
  paymentAdjustmentRowLabel,
  paymentAdjustmentSummary,
  paymentLimitError,
  priceOrder,
  type CartItemInput,
  type PricedLine,
} from "@/lib/pricing";
import type { CheckoutPrefill } from "@/lib/saved-info";
import {
  MAX_COUPON_CODES,
  resolveCouponApply,
  resolveCouponRefresh,
  type CouponApplyValidation,
} from "@/lib/coupons";
import {
  normalizePaymentVerification,
  validatePaymentVerification,
} from "@/lib/payment-verification";
import { effectiveAnswers, visibleBlockIds, withFieldDefaults } from "@/lib/conditions";
import { formatCalculationResult, withCalculationAnswers } from "@/lib/calculations";
import { sliderAnswerValue } from "@/lib/slider";
import { blockStyleCss } from "@/lib/block-style";
import {
  addressFieldRequired,
  customerInfoConfig,
  groupRuns,
  type AddressFieldKey,
} from "@/lib/builder-model";
import { countdownTargetMs } from "@/lib/countdown";
import { goalProducts, type SoldCounts } from "@/lib/sold-goals";
import {
  inlineErrorMap,
  validationBanner,
  type FieldErr,
} from "@/lib/field-errors";
import {
  FIELD_UPLOAD_ACCEPT,
  FIELD_UPLOAD_TYPES_LINE,
} from "@/lib/file-upload";
import { explicitCardColors, isManifestTheme, MANIFEST, MANIFEST_CARD_STYLE } from "@/lib/themes";
import { LoadBar } from "@/components/Manifest";
import {
  AgreementSection,
  CountdownBlock,
  DividerSection,
  FieldError,
  HeadingSection,
  HyperlinkSection,
  ImageChoiceInput,
  ImageSection,
  PRICE_REFERENCE_NOTE,
  PaymentMethodsPanel,
  ProofUpload,
  RatingInput,
  SectionHeader,
  SliderInput,
  SoldGoalSection,
  US_STATES,
} from "@/components/form-ui";
import {
  DEFAULT_USERNAME_LABEL,
  agreementMissingRequired,
  agreementToggleAnswers,
  formatMoney,
  methodConfirmation,
  paymentMethodPublished,
  verificationLabelFor,
  type Block,
  type BoothForm,
  type PaymentMethod,
  type Product,
  type Promotion,
  type ShippingOption,
} from "@/lib/types";

/**
 * The checkout half of the public form, shared by the store layout: it renders
 * every block except form_header / products (the store grid replaces the
 * product list; the moq_progress block renders the same load bar as the
 * list layout whenever an MOQ is set) and submits through
 * the exact same pipeline as the group-buy form: live totals from
 * lib/pricing.ts, coupon checks via /api/coupon, proof uploads via
 * /api/upload-proof, and the order itself via /api/submit (which re-prices
 * server-side). It mirrors the group-buy renderer's parity features: split
 * customer info with username, structured payment methods, confirmation and
 * text blocks, US state dropdown, and inline validation.
 */

const ADDRESS_FIELDS: {
  key: string;
  label: string;
  required: boolean;
  fieldName: string;
  autoComplete: string;
}[] = [
  { key: "name", label: "Full name", required: true, fieldName: "name", autoComplete: "name" },
  { key: "line1", label: "Street address", required: true, fieldName: "address-line1", autoComplete: "address-line1" },
  { key: "line2", label: "Apt / suite (optional)", required: false, fieldName: "address-line2", autoComplete: "address-line2" },
  { key: "city", label: "City", required: true, fieldName: "address-level2", autoComplete: "address-level2" },
  { key: "state", label: "State / region", required: false, fieldName: "address-level1", autoComplete: "address-level1" },
  { key: "postal", label: "ZIP / postal code", required: true, fieldName: "postal-code", autoComplete: "postal-code" },
  { key: "country", label: "Country", required: true, fieldName: "country", autoComplete: "country-name" },
];

const FIELD_BLOCK_TYPE_LIST = [
  "short_text", "long_text", "dropdown", "checkboxes", "radio", "number", "email", "phone",
  "price", "rating", "file_upload",
  // Tranche 2: hidden and calculation are deliberately absent (a hidden
  // field always has its seller-set value; a calculation is computed,
  // never required). Agreement validates in its own switch case.
  "date", "time", "slider", "multi_select", "image_choice", "poll",
];

export interface PlacedDetails {
  totalCents: number;
  buyerName: string;
  orderNumber: string | null;
  lines: PricedLine[];
  method: PaymentMethod | null;
  verification: string;
  proofSubmitted: boolean;
  payLater: boolean;
  adjustmentSummary: string | null;
  /** Totals breakdown mirroring the order detail (F10e). */
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  shippingName: string | null;
  paymentAdjCents: number;
}

interface AppliedCoupon {
  code: string;
  description: string;
  discount_cents: number;
  merchandise_cents: number;
  shipping_cents: number;
  fingerprint: string;
}

interface CouponCheckApplication {
  code: string;
  description: string;
  merchandise_cents: number;
  shipping_cents: number;
  discount_cents: number;
}

function computeFingerprint(
  list: CartItemInput[],
  shipId: string | null,
): string {
  return (
    list
      .map((i) => `${i.product_id}:${i.variant_id ?? ""}:${i.quantity}`)
      .sort()
      .join("|") + `#${shipId ?? ""}`
  );
}

export default function CheckoutForm({
  form,
  products,
  shippingOptions,
  promotions,
  items,
  onBack,
  onPlaced,
  preview = false,
  prefill = null,
  soldCounts = null,
}: {
  form: BoothForm;
  products: Product[];
  shippingOptions: ShippingOption[];
  promotions: Promotion[];
  items: CartItemInput[];
  onBack: () => void;
  onPlaced: (details: PlacedDetails) => void;
  /** Signed-in buyer's saved checkout info (P1-12): initial field values, editable, never written back from here. */
  prefill?: CheckoutPrefill | null;
  /**
   * Builder preview (via Storefront): totals and coupon checks stay live,
   * but the order is never submitted (submit disabled, /api/submit never
   * called) and proof uploads are inert.
   */
  preview?: boolean;
  /** Sold goal counts from product_sold_counts; null = no goal bars. */
  soldCounts?: SoldCounts | null;
}) {
  const theme = form.theme;
  const accent = theme.primary_color;
  const manifest = isManifestTheme(theme);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [firstName, setFirstName] = useState(prefill?.first_name ?? "");
  const [lastName, setLastName] = useState(prefill?.last_name ?? "");
  const [username, setUsername] = useState("");
  const [buyerContact, setBuyerContact] = useState(prefill?.contact ?? "");
  // Name & Email completeness (builder rebuild): display name + confirm email.
  const [displayName, setDisplayName] = useState(
    prefill ? `${prefill.first_name} ${prefill.last_name}`.trim() : "",
  );
  const [confirmContact, setConfirmContact] = useState("");
  const [buyerNotes, setBuyerNotes] = useState("");
  const [address, setAddress] = useState<Record<string, string>>(
    prefill?.address ?? {},
  );
  const [shippingId, setShippingId] = useState<string | null>(
    shippingOptions.length === 1 ? shippingOptions[0].id : null,
  );
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupons, setAppliedCoupons] = useState<AppliedCoupon[]>([]);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  // Coupon auto-refresh (post-rebuild fix): refs let the refresh loop
  // always read the latest cart/coupons without re-subscribing.
  const appliedCouponsRef = useRef<AppliedCoupon[]>([]);
  const itemsRef = useRef<CartItemInput[]>([]);
  const shippingIdRef = useRef<string | null>(null);
  const fingerprintRef = useRef("");
  const buyerContactRef = useRef("");
  const couponRefreshRunning = useRef(false);

  const [couponBusy, setCouponBusy] = useState(false);
  const [proofPath, setProofPath] = useState<string | null>(null);
  const [proofName, setProofName] = useState<string | null>(null);
  const [proofMsg, setProofMsg] = useState<string | null>(null);
  // File Upload fields (P1-9): per-block upload state; the stored path
  // rides in `answers` like any other field value.
  const [fileStates, setFileStates] = useState<
    Record<string, { name: string | null; uploading: boolean; msg: string | null }>
  >({});
  const [honeypot, setHoneypot] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedMethodId, setSelectedMethodId] = useState<string | null>(null);
  const [verification, setVerification] = useState("");
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  const paymentBlock = form.blocks.find((b) => b.type === "payment_instructions");
  // Unpublished methods are not offered at checkout (P0-7).
  const methods: PaymentMethod[] = (paymentBlock?.methods ?? []).filter(
    paymentMethodPublished,
  );
  const selectedMethod = methods.find((m) => m.id === selectedMethodId) ?? null;
  // Confirmation follows the selected method: "hash" = TXID required, proof
  // upload optional; "screenshot" = proof upload required, TXID optional.
  // No method selected (or none defined): the proof block's own flag rules.
  // "Request payment later" (P0-7) waives both requirements.
  const payLater = Boolean(form.settings?.request_payment_later);
  const selectedConfirmation = selectedMethod ? methodConfirmation(selectedMethod) : null;
  const customerBlock = form.blocks.find((b) => b.type === "customer_info");
  const usernameLabel = customerBlock?.username_label || DEFAULT_USERNAME_LABEL;
  const ciCfg = customerBlock ? customerInfoConfig(customerBlock) : null;
  const buyerName =
    `${firstName.trim()} ${lastName.trim()}`.trim() ||
    displayName.trim() ||
    username.trim().replace(/^@+/, "") ||
    buyerContact.trim();

  // Calculation fields (tranche 2): visibility and the live display
  // run over answers enriched with computed values, as in the
  // group-buy renderer. F5: calculations evaluate over the
  // DEFAULT-FILLED answers (price presets, slider resting values),
  // so moving one source recomputes from the values the buyer sees.
  const enrichedAnswers = useMemo(
    () => withCalculationAnswers(form.blocks, withFieldDefaults(form.blocks, answers)),
    [form.blocks, answers],
  );

  // Conditional visibility (P0-8): the shared engine decides which
  // blocks show for the current answers, exactly as in the group-buy
  // renderer and the submit route. Hidden blocks render nothing, skip
  // validation, and their answers are pruned from the submit payload.
  const visibleIds = useMemo(
    () => visibleBlockIds(form.blocks, enrichedAnswers),
    [form.blocks, enrichedAnswers],
  );

  // Order-notes placement (builder rebuild, Address panel): see the
  // group-buy renderer for the rule; the notes field lives in exactly
  // one card.
  const addressBlock = form.blocks.find((b) => b.type === "address");
  const notesPlacement: "customer_info" | "address" | "none" =
    addressBlock && addressBlock.show_order_notes === true
      ? "address"
      : addressBlock && addressBlock.show_order_notes === false
        ? "none"
        : "customer_info";
  const shippingRequired = form.settings?.shipping_required !== false;

  // Hidden fields (tranche 2): never rendered; the value comes from
  // the buyer's URL parameter when present, else the seller's fixed
  // value (filled once on mount; the server repeats the fixed-value
  // fallback via withFieldDefaults).
  useEffect(() => {
    const hiddenBlocks = form.blocks.filter((b) => b.type === "hidden");
    if (hiddenBlocks.length === 0) return;
    let params: URLSearchParams | null = null;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      params = null;
    }
    setAnswers((prev) => {
      let next = prev;
      for (const b of hiddenBlocks) {
        const fromUrl = b.url_param && params ? params.get(b.url_param) : null;
        const v = fromUrl != null && fromUrl !== "" ? fromUrl : (b.hidden_value ?? "");
        if (v && prev[b.id] !== v) {
          if (next === prev) next = { ...prev };
          next[b.id] = v;
        }
      }
      return next;
    });
  }, [form.blocks]);

  const fingerprint = useMemo(
    () => computeFingerprint(items, shippingId),
    [items, shippingId],
  );
  const shippingOption = shippingOptions.find((s) => s.id === shippingId) ?? null;
  const priced = useMemo(
    () => priceOrder({ products, items, shippingOption, promotions, sale: form.settings?.sale ?? null, now }),
    [products, items, shippingOption, promotions, form.settings?.sale, now],
  );
  const allowMultipleCoupons = Boolean(form.settings?.allow_multiple_coupons);
  const couponsCurrent =
    appliedCoupons.length > 0 &&
    appliedCoupons.every((c) => c.fingerprint === fingerprint);
  appliedCouponsRef.current = appliedCoupons;
  itemsRef.current = items;
  shippingIdRef.current = shippingId;
  fingerprintRef.current = fingerprint;
  buyerContactRef.current = buyerContact;
  const couponDiscount = couponsCurrent
    ? appliedCoupons.reduce((s, c) => s + c.discount_cents, 0)
    : 0;
  const couponMerchDiscount = couponsCurrent
    ? appliedCoupons.reduce((s, c) => s + c.merchandise_cents, 0)
    : 0;
  const couponShippingDiscount = couponsCurrent
    ? appliedCoupons.reduce((s, c) => s + c.shipping_cents, 0)
    : 0;
  const total = priced.total_cents - couponDiscount;
  // MOQ is a universal booth setting (one booth model): it applies in
  // the store layout exactly as in the list layout, and the load bar
  // shows whenever it is set.
  const moq = form.settings?.moq ?? 0;
  // Payment method adjustment + limit (P0-7): same engine helpers the
  // server uses at submit, so the displayed total is the charged total.
  const paymentAdjCents = selectedMethod
    ? paymentAdjustmentCents(selectedMethod, total)
    : 0;
  const paymentLimitErr = selectedMethod
    ? paymentLimitError(selectedMethod, total)
    : null;
  const displayTotal = total + paymentAdjCents;
  const paymentAdjSummary = selectedMethod
    ? paymentAdjustmentSummary(selectedMethod, paymentAdjCents)
    : null;

  function clearError(key: string) {
    setFieldErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function checkCouponCodes(
    codes: string[],
    forItems: CartItemInput[],
    forShippingId: string | null,
  ): Promise<{
    ok?: boolean;
    applications?: CouponCheckApplication[];
    discount_cents?: number;
    error?: string;
  }> {
    const res = await fetch("/api/coupon", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: form.slug,
        codes,
        items: forItems,
        shipping_option_id: forShippingId,
        buyer_contact: buyerContactRef.current.trim() || undefined,
      }),
    });
    return (await res.json()) as {
      ok?: boolean;
      applications?: CouponCheckApplication[];
      discount_cents?: number;
      error?: string;
    };
  }

  async function applyCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    const existingCodes = appliedCoupons.map((c) => c.code);
    if (existingCodes.includes(code)) {
      if (couponsCurrent) {
        setCouponMsg("That code is already applied.");
      } else {
        // Stale snapshot: re-applying an applied code refreshes the
        // whole set instead of dead-ending (post-rebuild fix).
        setCouponMsg("Refreshing your discounts...");
        void refreshCoupons();
      }
      return;
    }
    const candidate = allowMultipleCoupons ? [...existingCodes, code] : [code];
    if (candidate.length > MAX_COUPON_CODES) {
      setCouponMsg(`You can use up to ${MAX_COUPON_CODES} coupon codes.`);
      return;
    }
    setCouponMsg(null);
    setCouponBusy(true);
    try {
      const data = await checkCouponCodes(candidate, items, shippingId);
      // F3: a failed attempt leaves the applied coupons untouched;
      // only a successful validation changes the set.
      const outcome = resolveCouponApply(
        appliedCoupons,
        data,
        fingerprint,
        formatMoney,
      );
      setAppliedCoupons(outcome.applied);
      if (outcome.clearInput) setCouponInput("");
      setCouponMsg(outcome.message);
    } catch {
      setCouponMsg("Could not check the code. It will be validated when you place the order.");
    } finally {
      setCouponBusy(false);
    }
  }

  async function removeCoupon(code: string) {
    const remaining = appliedCoupons.filter((c) => c.code !== code);
    if (remaining.length === 0) {
      setAppliedCoupons([]);
      setCouponMsg(null);
      return;
    }
    try {
      const data = await checkCouponCodes(
        remaining.map((c) => c.code),
        items,
        shippingId,
      );
      if (data.ok && data.applications) {
        setAppliedCoupons(
          data.applications.map((a) => ({ ...a, fingerprint })),
        );
        setCouponMsg(null);
      } else {
        setAppliedCoupons(
          remaining.map((c) => ({ ...c, fingerprint: "stale" })),
        );
        setCouponMsg(data.error ?? "Coupon removed.");
      }
    } catch {
      setAppliedCoupons(remaining.map((c) => ({ ...c, fingerprint: "stale" })));
    }
  }

// Re-price the applied coupons against the current cart/shipping
  // (post-rebuild fix). Loops until the applied set's fingerprint
  // matches the live cart (a change mid-flight triggers another
  // pass). A code that genuinely no longer validates is removed WITH
  // a message naming it; the set is never left applied-but-unpriced,
  // and re-applying an applied code refreshes instead of dead-ending.
  async function refreshCoupons() {
    if (couponRefreshRunning.current) return;
    couponRefreshRunning.current = true;
    try {
      for (let pass = 0; pass < 3; pass++) {
        const existing = appliedCouponsRef.current;
        if (existing.length === 0) return;
        const fp = fingerprintRef.current;
        if (existing.every((c) => c.fingerprint === fp)) return;
        const codes = existing.map((c) => c.code);
        const forItems = itemsRef.current;
        const forShipping = shippingIdRef.current;
        let combined: CouponApplyValidation;
        try {
          combined = await checkCouponCodes(codes, forItems, forShipping);
        } catch {
          return; // network hiccup: leave the set; submit re-validates
        }
        let solo = new Map<string, CouponApplyValidation>();
        let survivorsCombined: CouponApplyValidation | null = null;
        if (!combined.ok) {
          const results = await Promise.all(
            codes.map(async (code) => {
              try {
                return [code, await checkCouponCodes([code], forItems, forShipping)] as const;
              } catch {
                return [code, { ok: false, error: "That code could not be re-checked." }] as const;
              }
            }),
          );
          solo = new Map(results);
          const survivors = codes.filter((c) => solo.get(c)?.ok);
          if (survivors.length > 1) {
            try {
              survivorsCombined = await checkCouponCodes(survivors, forItems, forShipping);
            } catch {
              survivorsCombined = null;
            }
          }
        }
        const outcome = resolveCouponRefresh({
          existing,
          combined,
          solo,
          survivorsCombined,
          fingerprint: fp,
        });
        // Only write back if the buyer has not changed the applied
        // set (applied/removed a code) while the checks ran.
        if (appliedCouponsRef.current.map((c) => c.code).join(",") === codes.join(",")) {
          setAppliedCoupons(outcome.applied);
          if (outcome.message) setCouponMsg(outcome.message);
        }
      }
    } finally {
      couponRefreshRunning.current = false;
    }
  }

  useEffect(() => {
    if (appliedCoupons.length === 0 || couponsCurrent) return;
    void refreshCoupons();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fingerprint, couponsCurrent, appliedCoupons]);

  async function uploadProof(file: File) {
    if (preview) {
      setProofMsg("File uploads are disabled in preview.");
      return;
    }
    setProofMsg("Uploading...");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("slug", form.slug);
    try {
      const res = await fetch("/api/upload-proof", { method: "POST", body: fd });
      const data = (await res.json()) as { path?: string; error?: string };
      if (!res.ok || !data.path) throw new Error(data.error ?? "Upload failed.");
      setProofPath(data.path);
      setProofName(file.name);
      setProofMsg(null);
      clearError("payment_proof");
    } catch (err) {
      setProofMsg(err instanceof Error ? err.message : "Upload failed.");
    }
  }

  function removeProof() {
    setProofPath(null);
    setProofName(null);
    setProofMsg(null);
  }

  async function uploadFieldFile(block: Block, file: File) {
    if (preview) {
      setFileStates((s) => ({
        ...s,
        [block.id]: { name: null, uploading: false, msg: "File uploads are disabled in preview." },
      }));
      return;
    }
    setFileStates((s) => ({
      ...s,
      [block.id]: { name: file.name, uploading: true, msg: null },
    }));
    const fd = new FormData();
    fd.append("file", file);
    fd.append("slug", form.slug);
    try {
      const res = await fetch("/api/upload-file", { method: "POST", body: fd });
      const data = (await res.json()) as { path?: string; error?: string };
      if (!res.ok || !data.path) throw new Error(data.error ?? "Upload failed.");
      clearError(block.id);
      setAnswers((a) => ({ ...a, [block.id]: data.path as string }));
      setFileStates((s) => ({
        ...s,
        [block.id]: { name: file.name, uploading: false, msg: null },
      }));
    } catch (err) {
      setFileStates((s) => ({
        ...s,
        [block.id]: {
          name: null,
          uploading: false,
          msg: err instanceof Error ? err.message : "Upload failed.",
        },
      }));
    }
  }

  function removeFieldFile(block: Block) {
    setAnswers((a) => ({ ...a, [block.id]: "" }));
    setFileStates((s) => ({
      ...s,
      [block.id]: { name: null, uploading: false, msg: null },
    }));
  }

  function validate(): FieldErr[] {
    const errs: FieldErr[] = [];
    const push = (key: string, label: string, message: string) =>
      errs.push({ key, label, message });
    if (items.length === 0) push("cart", "Your cart", "Your cart is empty.");
    else if (moq > 0 && priced.total_quantity < moq)
      push(
        "cart",
        "Minimum order",
        `This booth needs a minimum order of ${moq} items. You have ${priced.total_quantity}.`,
      );
    for (const block of form.blocks) {
      if (!visibleIds.has(block.id)) continue; // hidden blocks never trap the buyer
      switch (block.type) {
        case "form_header":
        case "products":
        case "moq_progress":
          break;
        case "customer_info": {
          const cfg = customerInfoConfig(block);
          if (cfg.required) {
            if (cfg.showFullName) {
              if (!firstName.trim()) push("first_name", "First name", "First name is required.");
              if (!lastName.trim()) push("last_name", "Last name", "Last name is required.");
            }
            if (cfg.showUsername && !username.trim())
              push("username", "Username", "Username is required.");
            if (cfg.showEmail && !buyerContact.trim())
              push("contact", "Contact", "Contact is required.");
          }
          if (
            cfg.confirmEmail &&
            cfg.showEmail &&
            buyerContact.trim() &&
            confirmContact.trim() !== buyerContact.trim()
          )
            push("contact_confirm", "Confirm email", "The email addresses do not match.");
          break;
        }
        case "address":
          if (shippingOptions.length > 0 && !shippingId && shippingRequired)
            push("shipping", "Shipping method", "Please choose a shipping option.");
          for (const f of ADDRESS_FIELDS) {
            if (
              addressFieldRequired(block, f.key as AddressFieldKey) &&
              !String(address[f.key] ?? "").trim()
            )
              push(`address.${f.key}`, f.label, `${f.label} is required.`);
          }
          break;
        case "payment_instructions":
          if (methods.length > 0) {
            if (!selectedMethod) {
              if (block.required !== false)
                push("payment_method", "Payment method", "Please choose a payment method.");
            } else if (paymentLimitErr) {
              push("payment_method", "Payment method", paymentLimitErr);
            } else if (selectedConfirmation === "hash") {
              // Launch-test fix #29: a hash method requires its TXID
              // whether or not the seller set a custom label; the
              // effective label (custom or the platform default) names
              // the field in messages.
              const vLabel = verificationLabelFor(selectedMethod);
              if (!payLater && !verification.trim())
                push(
                  "payment_verification",
                  vLabel,
                  `${vLabel} is required.`,
                );
              else if (verification.trim()) {
                // Fix 1 (FIXES.md): shared TXID format check; the
                // server repeats it authoritatively at submit.
                const err = validatePaymentVerification(selectedMethod, verification);
                if (err)
                  push("payment_verification", vLabel, err);
              }
            }
          }
          break;
        case "payment_proof": {
          const proofRequired = payLater
            ? false
            : selectedMethod
              ? selectedConfirmation === "screenshot"
              : block.required;
          if (proofRequired && !proofPath)
            push("payment_proof", "Payment proof", "Please upload your payment proof.");
          break;
        }
        case "confirmation":
          if (answers[block.id] !== "yes")
            push(block.id, block.label || "Confirmation", `Please confirm: ${block.label || "this statement"}`);
          break;
        case "agreement": {
          // Only builder-marked required items gate (F4); the message
          // names the missing items, matching the submit route.
          const missing = agreementMissingRequired(block, answers);
          if (missing.length > 0)
            push(
              block.id,
              block.label || "Agreement",
              `Please review and agree: ${missing.map((it) => it.text.trim()).filter(Boolean).join("; ")}`,
            );
          break;
        }
        default:
          if (block.required && FIELD_BLOCK_TYPE_LIST.includes(block.type)) {
            // A price field's seller preset counts as its value (the
            // buyer sees it prefilled; withFieldDefaults records it). A
            // slider always has a value: the thumb rests at its start.
            const v =
              block.type === "price"
                ? answers[block.id] || block.default_value || ""
                : block.type === "slider"
                  ? String(sliderAnswerValue(block, answers[block.id] as string | undefined))
                  : answers[block.id];
            if (v == null || v === "" || (Array.isArray(v) && v.length === 0))
              push(block.id, block.label || "Field", `${block.label || "This field"} is required.`);
          }
          break;
      }
    }
    return errs;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Preview is hard-blocked here as well as at the disabled button:
    // /api/submit is never called from a preview render.
    if (preview) return;
    const errs = validate();
    if (errs.length > 0) {
      // Fix 5 (FIXES.md): same single-message discipline as the
      // group-buy renderer; lib/field-errors.ts decides.
      setFieldErrors(inlineErrorMap(errs));
      setSummary(validationBanner(errs));
      const firstKey = errs[0].key;
      window.setTimeout(() => {
        document
          .querySelector(`[data-err="${firstKey}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
      return;
    }
    setFieldErrors({});
    setSummary(null);
    setBusy(true);
    try {
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: form.slug,
          buyer_name: buyerName,
          buyer_first_name:
            ciCfg && !ciCfg.showFullName ? undefined : firstName.trim(),
          buyer_last_name:
            ciCfg && !ciCfg.showFullName ? undefined : lastName.trim(),
          buyer_username:
            ciCfg && !ciCfg.showUsername
              ? undefined
              : username.trim().replace(/^@+/, ""),
          buyer_display_name:
            ciCfg?.showDisplayName && displayName.trim()
              ? displayName.trim()
              : undefined,
          buyer_contact: buyerContact.trim(),
          buyer_notes: buyerNotes.trim() || null,
          address: form.blocks.some((b) => b.type === "address") ? address : null,
          // Same pipeline as the group-buy renderer: prune hidden
          // blocks, recompute calculations, fill seller defaults.
          answers: withFieldDefaults(
            form.blocks,
            withCalculationAnswers(form.blocks, effectiveAnswers(form.blocks, answers)),
          ),
          items,
          shipping_option_id: shippingId,
          coupon_codes:
            appliedCoupons.length > 0
              ? appliedCoupons.map((c) => c.code)
              : couponInput.trim()
                ? [couponInput.trim().toUpperCase()]
                : [],
          coupon_code:
            appliedCoupons.length > 0
              ? null
              : couponInput.trim() || null,
          payment_proof_url: proofPath,
          payment_method_id: selectedMethod?.id ?? null,
          payment_verification: selectedMethod
            ? normalizePaymentVerification(selectedMethod, verification) || null
            : null,
          website: honeypot,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        order_number?: string;
        total_cents?: number;
      };
      if (!res.ok) throw new Error(data.error ?? "Submission failed.");
      onPlaced({
        totalCents: data.total_cents ?? displayTotal,
        buyerName,
        orderNumber: data.order_number ?? null,
        lines: priced.lines,
        method: selectedMethod,
        verification: selectedMethod
          ? normalizePaymentVerification(selectedMethod, verification)
          : "",
        proofSubmitted: Boolean(proofPath),
        payLater,
        adjustmentSummary: paymentAdjSummary,
        subtotalCents: priced.subtotal_cents,
        discountCents:
          priced.promo_discount_cents +
          priced.sale_discount_cents +
          couponMerchDiscount,
        shippingCents: shippingOption
          ? priced.free_shipping_applied
            ? 0
            : Math.max(0, priced.shipping_cents - couponShippingDiscount)
          : 0,
        shippingName: shippingOption?.name ?? null,
        paymentAdjCents,
      });
    } catch (err) {
      setSummary(err instanceof Error ? err.message : "Submission failed.");
      setBusy(false);
    }
  }

  const cardStyle: React.CSSProperties = manifest
    ? MANIFEST_CARD_STYLE
    : {
        borderRadius: theme.block_radius,
        ...explicitCardColors(theme),
        ...(theme.block_border_style === "shadow"
          ? { boxShadow: "0 1px 4px rgba(0,0,0,0.10)" }
          : theme.block_border_style === "solid"
            ? { border: "1px solid rgba(0,0,0,0.15)" }
            : theme.block_border_style === "dashed"
              ? { border: "1.5px dashed rgba(0,0,0,0.30)" }
              : {}),
      };
  const cardCls = manifest ? "text-neutral-900 p-5" : "bg-white text-neutral-900 p-5";
  // min-w-0 + box-border (FIXES.md fix 3): see PublicOrderForm; the
  // shared class keeps native date/time (and every other) input
  // inside its card at narrow widths.
  const inputCls = manifest
    ? "mt-1 w-full min-w-0 box-border rounded-xl border-2 border-[#12263A] px-3 py-2 bg-[#FFF6E8] text-neutral-900"
    : "mt-1 w-full min-w-0 box-border rounded-lg border border-neutral-300 px-3 py-2 bg-white text-neutral-900";
  const inputFlatCls = inputCls.replace("mt-1 ", "");

  function renderFieldBlock(block: Block) {
    const value = answers[block.id];
    const set = (v: string | string[]) => {
      clearError(block.id);
      setAnswers((a) => ({ ...a, [block.id]: v }));
    };
    return (
      <div key={block.id} data-err={block.id} style={blockStyleCss(block.style)}>
        <label className="block text-sm font-medium">
          {block.label}
          {block.required && <span style={{ color: accent }}> *</span>}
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
        {block.type === "price" && (
          <div>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-neutral-500">
                $
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={((value as string) ?? "") || block.default_value || ""}
                onChange={(e) => set(e.target.value.replace(/[^0-9.]/g, ""))}
                placeholder={block.placeholder || "0.00"}
                className={`${inputCls} pl-7`}
                aria-label={block.label || "Amount"}
              />
            </div>
            <p className="mt-1 text-xs text-neutral-500">{PRICE_REFERENCE_NOTE}</p>
          </div>
        )}
        {block.type === "rating" && (
          <RatingInput
            value={Number.parseInt((value as string) ?? "", 10) || 0}
            onChange={(n) => set(n === 0 ? "" : String(n))}
            accent={accent}
          />
        )}
        {block.type === "file_upload" && (
          <div>
            <ProofUpload
              fileName={
                fileStates[block.id]?.name ??
                (typeof value === "string" && value ? value.split("/").pop() ?? "Uploaded file" : null)
              }
              uploading={Boolean(fileStates[block.id]?.uploading)}
              onFile={(f) => void uploadFieldFile(block, f)}
              onRemove={() => removeFieldFile(block)}
              accent={accent}
              typesLine={FIELD_UPLOAD_TYPES_LINE}
              accept={FIELD_UPLOAD_ACCEPT}
            />
            {fileStates[block.id]?.msg && (
              <p className="mt-1 text-sm font-medium text-red-600" role="alert">
                {fileStates[block.id]?.msg}
              </p>
            )}
          </div>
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
        {(block.type === "radio" || block.type === "poll") && (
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
        {(block.type === "checkboxes" || block.type === "multi_select") && (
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
        {block.type === "date" && (
          <input
            type="date"
            value={((value as string) ?? "") || block.default_value || ""}
            onChange={(e) => set(e.target.value)}
            className={inputCls}
            aria-label={block.label || "Date"}
          />
        )}
        {block.type === "time" && (
          <input
            type="time"
            value={((value as string) ?? "") || block.default_value || ""}
            onChange={(e) => set(e.target.value)}
            className={inputCls}
            aria-label={block.label || "Time"}
          />
        )}
        {block.type === "slider" && (
          <SliderInput
            block={block}
            value={typeof value === "string" ? value : undefined}
            onChange={set}
            accent={accent}
          />
        )}
        {block.type === "image_choice" && (
          <ImageChoiceInput block={block} value={value} onChange={set} accent={accent} />
        )}
        {block.type === "calculation" && (
          <div
            className={`${inputCls} bg-neutral-50 font-semibold tabular-nums`}
            aria-readonly="true"
            aria-label={block.label || "Calculated result"}
          >
            {formatCalculationResult(
              block,
              typeof enrichedAnswers[block.id] === "string" && enrichedAnswers[block.id] !== ""
                ? Number.parseFloat(enrichedAnswers[block.id] as string)
                : null,
            )}
          </div>
        )}
        <FieldError message={fieldErrors[block.id]} />
      </div>
    );
  }

  function renderBlock(block: Block, grouped = false) {
    // Merge groups (builder rebuild): grouped blocks render inside
    // the group's shared container; card chrome and body headings are
    // suppressed, the block style still applies.
    const wrapCls = grouped ? "" : cardCls;
    const wrapStyle = grouped
      ? blockStyleCss(block.style)
      : { ...cardStyle, ...blockStyleCss(block.style) };
    switch (block.type) {
      case "form_header":
      case "products":
        // The store grid replaces the product list; the store renders
        // its own header.
        return null;
      case "moq_progress": {
        // Same load bar as the list layout (one booth model): shown
        // whenever an MOQ is set, hidden when there is none. The
        // per-product Sold goal section (audit rows 15-16) renders
        // above it when goal products and counts exist, and takes
        // the block's Title / Helper Text; the cart bar then uses
        // its computed labels. With no goals this case renders
        // exactly what it always has.
        const goals = soldCounts ? goalProducts(products) : [];
        const hasGoals = goals.length > 0;
        if (!hasGoals && moq <= 0) return null;
        const pct = moq > 0 ? Math.min(100, Math.round((priced.total_quantity / moq) * 100)) : 0;
        const goalSection = hasGoals ? (
          <SoldGoalSection
            products={products}
            soldCounts={soldCounts}
            accent={accent}
            manifest={manifest}
            heading={block.heading || "Group Buy Progress"}
            helperText={block.text || "Progress by product."}
          />
        ) : null;
        const cartHelper =
          priced.total_quantity >= moq
            ? "Minimum reached, you can place your order."
            : `Add ${moq - priced.total_quantity} more item${moq - priced.total_quantity === 1 ? "" : "s"} to order.`;
        if (manifest) {
          return (
            <section key={block.id} className={wrapCls} style={wrapStyle}>
              {goalSection}
              {moq > 0 && (
                <div className={hasGoals ? "mt-5" : undefined}>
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
                </div>
              )}
            </section>
          );
        }
        return (
          <section key={block.id} className={wrapCls} style={wrapStyle}>
            {goalSection}
            {moq > 0 && (
              <div className={hasGoals ? "mt-5" : undefined}>
                <div className="flex justify-between text-sm font-medium">
                  <span>
                    {hasGoals
                      ? `Minimum order: ${moq} items`
                      : block.heading || `Minimum order: ${moq} items`}
                  </span>
                  <span>{priced.total_quantity} / {moq}</span>
                </div>
                <div className="mt-2 h-3 overflow-hidden rounded-full bg-neutral-200">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, backgroundColor: accent }}
                  />
                </div>
                <p className="mt-2 text-xs text-neutral-500">
                  {hasGoals ? cartHelper : block.text || cartHelper}
                </p>
              </div>
            )}
          </section>
        );
      }
      case "customer_info": {
        const cfg = customerInfoConfig(block);
        const star = cfg.required ? <span style={{ color: accent }}>*</span> : null;
        return (
          <section key={block.id} className={`${wrapCls} space-y-4`} style={wrapStyle}>
            {!grouped && <h2 className="font-semibold">{block.heading || "Your details"}</h2>}
            {cfg.showFullName && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div data-err="first_name">
                  <label className="block text-sm font-medium">
                    First name {star}
                    <input
                      value={firstName}
                      onChange={(e) => { clearError("first_name"); setFirstName(e.target.value); }}
                      className={inputCls}
                      placeholder="First name"
                      name="given-name"
                      autoComplete="given-name"
                    />
                  </label>
                  <FieldError message={fieldErrors.first_name} />
                </div>
                <div data-err="last_name">
                  <label className="block text-sm font-medium">
                    Last name {star}
                    <input
                      value={lastName}
                      onChange={(e) => { clearError("last_name"); setLastName(e.target.value); }}
                      className={inputCls}
                      placeholder="Last name"
                      name="family-name"
                      autoComplete="family-name"
                    />
                  </label>
                  <FieldError message={fieldErrors.last_name} />
                </div>
              </div>
            )}
            {cfg.showDisplayName && (
              <div data-err="display_name">
                <label className="block text-sm font-medium">
                  Display name (optional)
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className={inputCls}
                    placeholder="The name shown on your order"
                    name="display-name"
                    autoComplete="nickname"
                  />
                </label>
              </div>
            )}
            {cfg.showEmail && (
              <div data-err="contact">
                <label className="block text-sm font-medium">
                  Contact (Telegram handle, email, or phone) {star}
                  <input value={buyerContact} onChange={(e) => { clearError("contact"); setBuyerContact(e.target.value); }} className={inputCls} placeholder="@yourhandle" name="email" autoComplete="email" />
                </label>
                <FieldError message={fieldErrors.contact} />
              </div>
            )}
            {cfg.showEmail && cfg.confirmEmail && (
              <div data-err="contact_confirm">
                <label className="block text-sm font-medium">
                  Confirm email {star}
                  <input value={confirmContact} onChange={(e) => { clearError("contact_confirm"); setConfirmContact(e.target.value); }} className={inputCls} placeholder="Repeat your email" name="confirm-email" autoComplete="email" />
                </label>
                <FieldError message={fieldErrors.contact_confirm} />
              </div>
            )}
            {cfg.showUsername && (
              <div data-err="username">
                <label className="block text-sm font-medium">
                  {usernameLabel} {star}
                  <span className="relative mt-1 block">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400">@</span>
                    <input
                      value={username}
                      onChange={(e) => { clearError("username"); setUsername(e.target.value); }}
                      className={`${inputFlatCls} pl-7`}
                      placeholder="username"
                      name="username"
                      autoComplete="username"
                    />
                  </span>
                </label>
                <FieldError message={fieldErrors.username} />
              </div>
            )}
            {notesPlacement === "customer_info" && (
              <label className="block text-sm font-medium">
                Notes (optional)
                <textarea value={buyerNotes} onChange={(e) => setBuyerNotes(e.target.value)} rows={2} className={inputCls} />
              </label>
            )}
          </section>
        );
      }
      case "address":
        return (
          <section key={block.id} className={`${wrapCls} space-y-4`} style={wrapStyle}>
            {!grouped && <h2 className="font-semibold">Shipping address</h2>}
            {shippingOptions.length > 0 && (
              <div className="space-y-2" data-err="shipping">
                <p className="text-sm font-medium">Shipping method {shippingRequired && <span style={{ color: accent }}>*</span>}</p>
                {shippingOptions.map((s) => (
                  <label key={s.id} className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 px-3 py-2 text-sm">
                    <span className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="shipping"
                        checked={shippingId === s.id}
                        onChange={() => { clearError("shipping"); setShippingId(s.id); }}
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
                <FieldError message={fieldErrors.shipping} />
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {ADDRESS_FIELDS.map((f) => {
                const fieldRequired = addressFieldRequired(block, f.key as AddressFieldKey);
                return (
                <div
                  key={f.key}
                  data-err={`address.${f.key}`}
                  className={f.key === "line1" || f.key === "name" ? "sm:col-span-2" : ""}
                >
                  <label className="block text-sm font-medium">
                    {f.key === "line2" && fieldRequired ? "Apt / suite" : f.label}
                    {fieldRequired && <span style={{ color: accent }}> *</span>}
                    {f.key === "state" && !block.international ? (
                      <select
                        value={address[f.key] ?? ""}
                        name={f.fieldName}
                        autoComplete={f.autoComplete}
                        onChange={(e) => {
                          clearError(`address.${f.key}`);
                          setAddress((a) => ({ ...a, [f.key]: e.target.value }));
                        }}
                        className={inputCls}
                      >
                        <option value="">Select state</option>
                        {US_STATES.map((s) => (
                          <option key={s.code} value={s.code}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        value={address[f.key] ?? ""}
                        name={f.fieldName}
                        autoComplete={f.autoComplete}
                        inputMode={f.key === "postal" ? "numeric" : undefined}
                        onChange={(e) => {
                          clearError(`address.${f.key}`);
                          setAddress((a) => ({ ...a, [f.key]: e.target.value }));
                        }}
                        className={inputCls}
                      />
                    )}
                  </label>
                  <FieldError message={fieldErrors[`address.${f.key}`]} />
                </div>
                );
              })}
            </div>
            {notesPlacement === "address" && (
              <label className="block text-sm font-medium">
                Order Notes
                <textarea value={buyerNotes} onChange={(e) => setBuyerNotes(e.target.value)} rows={2} className={inputCls} />
              </label>
            )}
          </section>
        );
      case "payment_instructions":
        if (!block.text && methods.length === 0) return null;
        return (
          <section key={block.id} className={wrapCls} style={wrapStyle}>
            {!grouped && <h2 className="font-semibold">How to pay</h2>}
            {block.text && (
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-neutral-700">{block.text}</p>
            )}
            <PaymentMethodsPanel
              methods={methods}
              selectedId={selectedMethodId}
              onSelect={(id) => {
                clearError("payment_method");
                clearError("payment_proof");
                setSelectedMethodId(id);
                setVerification("");
              }}
              verification={verification}
              onVerification={(v) => {
                clearError("payment_verification");
                setVerification(v);
              }}
              totalCents={displayTotal}
              accent={accent}
              inputCls={inputCls}
              methodError={fieldErrors.payment_method}
              verificationError={fieldErrors.payment_verification}
              verificationRequired={!payLater && selectedConfirmation === "hash"}
              payLater={payLater}
              adjustmentSummary={paymentAdjSummary}
            />
          </section>
        );
      case "payment_proof": {
        const proofRequired = payLater
          ? false
          : selectedMethod
            ? selectedConfirmation === "screenshot"
            : block.required;
        const proofCopy = payLater
          ? "Payment will be requested later, so proof is optional. You can still upload it now if you have already paid."
          : selectedMethod && selectedConfirmation === "screenshot"
            ? `Upload a screenshot of your ${selectedMethod.label} confirmation.`
            : block.instructions || "Upload a screenshot or receipt of your payment.";
        return (
          <section key={block.id} className={wrapCls} style={wrapStyle} data-err="payment_proof">
            {!grouped && (
              <h2 className="font-semibold">
                Payment proof {proofRequired && <span style={{ color: accent }}>*</span>}
              </h2>
            )}
            <p className="mt-1 text-sm text-neutral-600">{proofCopy}</p>
            <ProofUpload
              fileName={proofName}
              uploading={proofMsg === "Uploading..."}
              onFile={(f) => void uploadProof(f)}
              onRemove={removeProof}
              accent={accent}
            />
            {proofMsg && proofMsg !== "Uploading..." && (
              <p className="mt-2 text-sm text-neutral-500">{proofMsg}</p>
            )}
            <FieldError message={fieldErrors.payment_proof} />
          </section>
        );
      }
      case "coupon":
        return (
          <section key={block.id} className={wrapCls} style={wrapStyle}>
            {!grouped && <h2 className="font-semibold">Coupon code</h2>}
            {block.text && (
              <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-600">{block.text}</p>
            )}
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
                disabled={couponBusy}
                className={`shrink-0 px-4 py-2 font-semibold text-white disabled:opacity-60 ${manifest ? "mf-btn" : "rounded-lg"}`}
                style={{ backgroundColor: accent }}
              >
                {couponBusy ? "Applying…" : "Apply"}
              </button>
            </div>
            {allowMultipleCoupons && (
              <p className="mt-1 text-xs text-neutral-500">
                You can apply up to {MAX_COUPON_CODES} codes.
              </p>
            )}
            {couponMsg && <p className="mt-2 text-sm text-neutral-600">{couponMsg}</p>}
            {appliedCoupons.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {appliedCoupons.map((c) => (
                  <span
                    key={c.code}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800"
                  >
                    {c.code} ({c.description})
                    <button
                      type="button"
                      onClick={() => void removeCoupon(c.code)}
                      aria-label={`Remove coupon ${c.code}`}
                      className="ml-0.5 font-bold leading-none"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            {appliedCoupons.length > 0 && !couponsCurrent && (
              <p className="mt-1 text-xs text-amber-700">Your cart changed. Your coupons are being re-checked.</p>
            )}
          </section>
        );
      case "confirmation": {
        const checked = answers[block.id] === "yes";
        return (
          <section key={block.id} className={wrapCls} style={wrapStyle} data-err={block.id}>
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => {
                  clearError(block.id);
                  setAnswers((a) => ({ ...a, [block.id]: e.target.checked ? "yes" : "" }));
                }}
                className="mt-0.5 h-5 w-5 shrink-0"
                style={{ accentColor: accent }}
              />
              <span className="whitespace-pre-wrap leading-6">{block.text || block.label}</span>
            </label>
            <FieldError message={fieldErrors[block.id]} />
          </section>
        );
      }
      case "text_panel":
        if (!block.text && !block.heading) return null;
        return (
          <section key={block.id} className={wrapCls} style={wrapStyle}>
            {block.heading && <h2 className="font-semibold">{block.heading}</h2>}
            {block.text && (
              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-neutral-700">{block.text}</p>
            )}
          </section>
        );
      case "countdown":
        return (
          <section key={block.id} className={wrapCls} style={wrapStyle}>
            <CountdownBlock
              title={block.heading}
              text={block.text}
              targetMs={countdownTargetMs(block.target_date, block.target_time, block.target_tz)}
            />
          </section>
        );
      case "hidden":
        // Never rendered to the buyer; its value rides in answers only.
        return null;
      case "page_break":
        // Add Page applies to the group-buy renderer only; the
        // storefront keeps its own single-page checkout flow.
        return null;
      case "heading":
        return <HeadingSection key={block.id} block={block} />;
      case "hyperlink":
        return <HyperlinkSection key={block.id} block={block} accent={accent} />;
      case "divider":
        return <DividerSection key={block.id} block={block} />;
      case "image":
        return <ImageSection key={block.id} block={block} />;
      case "section":
        return (
          <SectionHeader key={block.id} block={block} cardCls={wrapCls} cardStyle={wrapStyle} />
        );
      case "agreement":
        return (
          <AgreementSection
            key={block.id}
            block={block}
            answers={answers}
            onToggle={(itemId, checked) => {
              clearError(block.id);
              setAnswers((a) => agreementToggleAnswers(block, a, itemId, checked));
            }}
            accent={accent}
            cardCls={wrapCls}
            cardStyle={wrapStyle}
            error={fieldErrors[block.id]}
          />
        );
      default:
        // Field blocks style themselves inside renderFieldBlock.
        return grouped ? (
          <div key={block.id}>{renderFieldBlock(block)}</div>
        ) : (
          <section key={block.id} className={cardCls} style={cardStyle}>
            {renderFieldBlock(block)}
          </section>
        );
    }
  }

  /**
   * Render the checkout blocks with merge groups wrapped in one
   * shared container (builder rebuild), mirroring the group-buy
   * renderer. The storefront checkout is a single page, so groups run
   * over the whole visible list.
   */
  function renderCheckoutBlocks() {
    const visible = form.blocks.filter((b) => visibleIds.has(b.id));
    return groupRuns(visible).map((run) => {
      if (run.groupId && run.blocks.length > 1) {
        return (
          <div key={run.groupId} className={`${cardCls} space-y-5`} style={cardStyle}>
            {run.blocks[0].group_name && (
              <h2 className="font-semibold">{run.blocks[0].group_name}</h2>
            )}
            {run.blocks.map((b) => renderBlock(b, true))}
          </div>
        );
      }
      return run.blocks.map((b) => renderBlock(b));
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col" style={{ gap: theme.section_spacing ?? 20 }}>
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

      <section className={cardCls} style={cardStyle} data-err="cart">
        <h2 className="font-semibold">Your cart</h2>
        {moq > 0 && !form.blocks.some((b) => b.type === "moq_progress") && (
          <p className="mt-1 text-sm font-medium text-neutral-600">
            Minimum order: {moq} item{moq === 1 ? "" : "s"}
          </p>
        )}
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
        <FieldError message={fieldErrors.cart} />
      </section>

      {renderCheckoutBlocks()}

      <div className="rounded-2xl bg-neutral-900 p-4 text-white shadow-lg">
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-neutral-300">Subtotal</dt>
            <dd>{formatMoney(priced.subtotal_cents + priced.promo_discount_cents + priced.sale_discount_cents)}</dd>
          </div>
          {priced.promo_discount_cents + couponMerchDiscount > 0 && (
            <div className="flex justify-between text-emerald-300">
              <dt>Discounts</dt>
              <dd>-{formatMoney(priced.promo_discount_cents + couponMerchDiscount)}</dd>
            </div>
          )}
          {priced.promo_summary.length > 0 && (
            <p className="text-xs text-neutral-400">{priced.promo_summary.join(" · ")}</p>
          )}
          {priced.sale_discount_cents > 0 && (
            <div className="flex justify-between text-emerald-300">
              <dt>{priced.sale_name ?? "Sale"}</dt>
              <dd>-{formatMoney(priced.sale_discount_cents)}</dd>
            </div>
          )}
          {priced.sale_summary.length > 0 && (
            <p className="text-xs text-neutral-400">{priced.sale_summary.join(" · ")}</p>
          )}
          <div className="flex justify-between">
            <dt className="text-neutral-300">Shipping</dt>
            <dd>
              {shippingOption
                ? priced.free_shipping_applied
                  ? "Free"
                  : formatMoney(Math.max(0, priced.shipping_cents - couponShippingDiscount))
                : "Select at checkout"}
            </dd>
          </div>
          {paymentAdjCents !== 0 && selectedMethod && (
            <div className="flex justify-between">
              <dt className="text-neutral-300">
                {paymentAdjustmentRowLabel(selectedMethod)}
              </dt>
              <dd>
                {paymentAdjCents > 0 ? "+" : "-"}
                {formatMoney(Math.abs(paymentAdjCents))}
              </dd>
            </div>
          )}
          {paymentLimitErr && (
            <p className="text-xs font-medium text-red-300">{paymentLimitErr}</p>
          )}
          <div className="flex justify-between border-t border-neutral-700 pt-2 text-base font-bold">
            <dt>Total</dt>
            <dd>{formatMoney(displayTotal)}</dd>
          </div>
        </dl>
        {summary && (
          <p className="mt-3 rounded-lg bg-red-600/90 px-3 py-2 text-sm font-medium text-white" role="alert">
            {summary}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || preview}
          className={`mt-3 w-full py-3 font-semibold text-white disabled:opacity-50 ${manifest ? "mf-btn" : "rounded-xl"}`}
          style={{ backgroundColor: accent }}
        >
          {preview ? "Preview only" : busy ? "Placing order..." : "Place order"}
        </button>
        <p className="mt-2 text-center text-xs text-neutral-400">
          You pay the seller directly, never through BoothForm. Add your proof or transaction ID where asked, and the seller confirms your order.
        </p>
      </div>
    </form>
  );
}
