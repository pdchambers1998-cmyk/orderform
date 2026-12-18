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
import { MAX_COUPON_CODES } from "@/lib/coupons";
import {
  normalizePaymentVerification,
  validatePaymentVerification,
} from "@/lib/payment-verification";
import { effectiveAnswers, visibleBlockIds, withFieldDefaults } from "@/lib/conditions";
import { blockStyleCss } from "@/lib/block-style";
import { countdownTargetMs } from "@/lib/countdown";
import {
  FIELD_UPLOAD_ACCEPT,
  FIELD_UPLOAD_TYPES_LINE,
} from "@/lib/file-upload";
import { isManifestTheme, MANIFEST, MANIFEST_CARD_STYLE } from "@/lib/themes";
import { LoadBar, ManifestTitle, ProductStamps } from "@/components/Manifest";
import {
  CountdownBlock,
  FieldError,
  PRICE_REFERENCE_NOTE,
  PaymentMethodsPanel,
  PaymentMethodSummary,
  ProductGallery,
  ProofUpload,
  RatingInput,
  ScrollButtons,
  US_STATES,
} from "@/components/form-ui";
import {
  DEFAULT_USERNAME_LABEL,
  effectiveBasePrice,
  formatMoney,
  formatOrderNumber,
  methodConfirmation,
  paymentMethodPublished,
  productImages,
  unitPriceFor,
  variantOutOfStock,
  variantStockSuffix,
  type Block,
  type EzForm,
  type PaymentMethod,
  type Product,
  type Promotion,
  type ShippingOption,
} from "@/lib/types";

interface CartLine extends CartItemInput {}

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
];

interface FieldErr {
  key: string;
  label: string;
  message: string;
}

interface DraftShape {
  lines: Record<string, CartLine>;
  shippingId: string | null;
  selectedMethodId: string | null;
  verification: string;
  answers: Record<string, string | string[]>;
  firstName: string;
  lastName: string;
  username: string;
  buyerContact: string;
  buyerNotes: string;
  address: Record<string, string>;
  couponInput: string;
  appliedCodes?: string[];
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

interface PlacedInfo {
  orderNumber: string | null;
  totalCents: number;
  lines: PricedLine[];
  method: PaymentMethod | null;
  verification: string;
  proofSubmitted: boolean;
  payLater: boolean;
  adjustmentSummary: string | null;
}

export default function PublicOrderForm({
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
   * Builder preview: render and interact (quantities, totals, coupon
   * checks) but never place an order. Submit is disabled, proof uploads
   * and reports are inert, and the buyer draft autosave is fully off so a
   * seller's preview never touches a real buyer's saved draft.
   */
  preview?: boolean;
}) {
  const theme = form.theme;
  const accent = theme.primary_color;
  const manifest = isManifestTheme(theme);
  const [lines, setLines] = useState<Record<string, CartLine>>({});
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [buyerContact, setBuyerContact] = useState("");
  const [buyerNotes, setBuyerNotes] = useState("");
  const [address, setAddress] = useState<Record<string, string>>({});
  const [shippingId, setShippingId] = useState<string | null>(
    shippingOptions.length === 1 ? shippingOptions[0].id : null,
  );
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupons, setAppliedCoupons] = useState<AppliedCoupon[]>([]);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [proofPath, setProofPath] = useState<string | null>(null);
  const [proofName, setProofName] = useState<string | null>(null);
  const [proofMsg, setProofMsg] = useState<string | null>(null);
  // File Upload fields (P1-9): per-block upload state (display name +
  // progress + error). The stored path itself rides in `answers`, so
  // drafts and the submit payload treat it like any other field value.
  const [fileStates, setFileStates] = useState<
    Record<string, { name: string | null; uploading: boolean; msg: string | null }>
  >({});
  const [honeypot, setHoneypot] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState(false);
  const [placedInfo, setPlacedInfo] = useState<PlacedInfo | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("Scam or fraud");
  const [reportDetails, setReportDetails] = useState("");
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [productsOpen, setProductsOpen] = useState(true);
  const [selectedMethodId, setSelectedMethodId] = useState<string | null>(null);
  const [verification, setVerification] = useState("");
  const coverEnabled = Boolean(form.settings?.cover_step);
  const [step, setStep] = useState<1 | 2>(coverEnabled ? 1 : 2);
  // Cover-step expand (EZFormz PTX pattern): the cover card stays mounted at
  // the top and the order form expands underneath it. Next deliberately does
  // NOT scroll down to the form (that yanked the viewport past the cover and
  // the pop-out read as a screen swap). The cover stays in view and the
  // expansion is watched in place; the only scroll is the minimum needed to
  // bring the cover's bottom edge, the boundary the form pops out from, on
  // screen when it starts off screen.
  const coverTopRef = useRef<HTMLDivElement>(null);
  const coverCardRef = useRef<HTMLDivElement>(null);
  const orderRegionRef = useRef<HTMLDivElement>(null);

  function goToOrderStep() {
    setStep(2);
    window.setTimeout(() => {
      const cover = coverCardRef.current;
      if (!cover) return;
      const rect = cover.getBoundingClientRect();
      const vh = window.innerHeight;
      if (rect.bottom <= vh) return; // boundary already in view: no scroll
      if (rect.height + 56 <= vh) {
        // The whole cover (plus the progress header above it) fits: rest it
        // at the top of the viewport and let the form expand beneath it.
        coverTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        // Cover taller than the viewport: scroll just enough to rest its
        // bottom edge near the bottom of the viewport, so the boundary the
        // form expands from stays visible.
        window.scrollTo({
          top: Math.max(0, window.scrollY + rect.bottom - vh + 16),
          behavior: "smooth",
        });
      }
    }, 80);
  }
  function backToCover() {
    setStep(1);
    window.setTimeout(() => {
      coverTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  // ------------------------------------------------------------ draft autosave
  const draftKey = `orderform-draft:${form.slug}`;
  const [draftPhase, setDraftPhase] = useState<"loading" | "offered" | "active">("loading");
  const [pendingDraft, setPendingDraft] = useState<DraftShape | null>(null);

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
  const buyerName = `${firstName.trim()} ${lastName.trim()}`.trim();

  const items = useMemo(() => Object.values(lines), [lines]);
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
  // Payment method adjustment + limit (P0-7), figured with the same
  // engine helpers the server uses at submit: the adjustment applies to
  // the final pre-adjustment total (after coupons), and the total the
  // buyer sees is the total the server will charge.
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
  const moq = form.settings?.moq ?? 0;

  // Conditional visibility (P0-8): the shared engine decides which
  // blocks show for the current answers. Hidden blocks render nothing,
  // skip validation, and their answers are pruned from the submit
  // payload (effectiveAnswers); the server re-runs the same engine.
  const visibleIds = useMemo(
    () => visibleBlockIds(form.blocks, answers),
    [form.blocks, answers],
  );

  const draftShape: DraftShape = useMemo(
    () => ({
      lines, shippingId, selectedMethodId, verification, answers,
      firstName, lastName, username, buyerContact, buyerNotes, address, couponInput,
      appliedCodes: appliedCoupons.map((c) => c.code),
    }),
    [lines, shippingId, selectedMethodId, verification, answers, firstName, lastName, username, buyerContact, buyerNotes, address, couponInput, appliedCoupons],
  );
  const draftShapeRef = useRef(draftShape);
  draftShapeRef.current = draftShape;

  function draftHasContent(d: DraftShape): boolean {
    if (Object.keys(d.lines ?? {}).length > 0) return true;
    if (d.firstName || d.lastName || d.username || d.buyerContact || d.buyerNotes) return true;
    if (Object.values(d.answers ?? {}).some((v) => v !== "" && !(Array.isArray(v) && v.length === 0))) return true;
    if (Object.values(d.address ?? {}).some((v) => v)) return true;
    if (d.selectedMethodId || d.verification) return true;
    if (d.appliedCodes && d.appliedCodes.length > 0) return true;
    if (d.couponInput) return true;
    return false;
  }

  useEffect(() => {
    if (preview) {
      // Preview never reads or offers a real checkout draft.
      setDraftPhase("active");
      return;
    }
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (raw) {
        const parsed = JSON.parse(raw) as DraftShape;
        if (parsed && draftHasContent(parsed)) {
          setPendingDraft(parsed);
          setDraftPhase("offered");
          return;
        }
      }
    } catch {
      // Unreadable draft = no draft.
    }
    setDraftPhase("active");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey, preview]);

  useEffect(() => {
    if (preview) return;
    if (draftPhase !== "active" || placed) return;
    try {
      window.localStorage.setItem(draftKey, JSON.stringify(draftShapeRef.current));
    } catch {
      // Storage full/blocked: the form still works without autosave.
    }
  }, [draftPhase, placed, draftShape, draftKey, preview]);

  function resumeDraft() {
    if (!pendingDraft) return;
    const d = pendingDraft;
    const validLines: Record<string, CartLine> = {};
    for (const [key, line] of Object.entries(d.lines ?? {})) {
      const product = products.find((p) => p.id === line.product_id);
      if (!product) continue;
      if (line.variant_id && !product.variants.some((v) => v.id === line.variant_id)) continue;
      validLines[key] = line;
    }
    setLines(validLines);
    setShippingId(d.shippingId ?? null);
    setSelectedMethodId(d.selectedMethodId ?? null);
    setVerification(d.verification ?? "");
    setAnswers(d.answers ?? {});
    setFirstName(d.firstName ?? "");
    setLastName(d.lastName ?? "");
    setUsername(d.username ?? "");
    setBuyerContact(d.buyerContact ?? "");
    setBuyerNotes(d.buyerNotes ?? "");
    setAddress(d.address ?? {});
    setCouponInput(d.couponInput ?? "");
    setPendingDraft(null);
    setDraftPhase("active");
    // Re-validate any coupon codes saved in the draft against the
    // resumed cart; stale or invalid codes are dropped silently (the
    // server re-validates at submit regardless).
    const codes = (d.appliedCodes ?? []).filter(Boolean);
    if (codes.length > 0) {
      const resumeItems = Object.values(validLines);
      const resumeShippingId = d.shippingId ?? null;
      void (async () => {
        try {
          const data = await checkCouponCodes(codes, resumeItems, resumeShippingId);
          if (data.ok && data.applications) {
            const fp = computeFingerprint(resumeItems, resumeShippingId);
            setAppliedCoupons(
              data.applications.map((a) => ({ ...a, fingerprint: fp })),
            );
          }
        } catch {
          // Draft coupons are best-effort.
        }
      })();
    }
  }

  function discardDraft() {
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // Nothing to clean up.
    }
    setPendingDraft(null);
    setDraftPhase("active");
  }

  // ------------------------------------------------------------------- helpers
  function clearError(key: string) {
    setFieldErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function setLine(product: Product, variantId: string | null, quantity: number) {
    clearError("products");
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
  function subtotalFor(productId: string): number {
    return priced.lines
      .filter((l) => l.product_id === productId)
      .reduce((s, l) => s + l.line_total_cents, 0);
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
        buyer_contact: buyerContact.trim() || undefined,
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
      setCouponMsg("That code is already applied.");
      return;
    }
    const candidate = allowMultipleCoupons ? [...existingCodes, code] : [code];
    if (candidate.length > MAX_COUPON_CODES) {
      setCouponMsg(`You can use up to ${MAX_COUPON_CODES} coupon codes.`);
      return;
    }
    setCouponMsg(null);
    try {
      const data = await checkCouponCodes(candidate, items, shippingId);
      if (data.ok && data.applications) {
        setAppliedCoupons(
          data.applications.map((a) => ({ ...a, fingerprint })),
        );
        setCouponInput("");
        setCouponMsg(`Applied: -${formatMoney(data.discount_cents ?? 0)}`);
      } else {
        if (!allowMultipleCoupons) setAppliedCoupons([]);
        setCouponMsg(data.error ?? "That code is not valid.");
      }
    } catch {
      setCouponMsg("Could not check the code. It will be validated when you place the order.");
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

  async function submitReport() {
    if (preview) {
      setReportMsg("Reports are disabled in preview.");
      return;
    }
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

  // ---------------------------------------------------------------- validation
  function validate(): FieldErr[] {
    const errs: FieldErr[] = [];
    const push = (key: string, label: string, message: string) =>
      errs.push({ key, label, message });
    for (const block of form.blocks) {
      if (!visibleIds.has(block.id)) continue; // hidden blocks never trap the buyer
      switch (block.type) {
        case "products":
          if (items.length === 0)
            push("products", "Products", "Add at least one product to your order.");
          else if (moq > 0 && priced.total_quantity < moq)
            push("products", "Products", `This form needs a minimum of ${moq} items.`);
          break;
        case "customer_info":
          if (!firstName.trim()) push("first_name", "First name", "First name is required.");
          if (!lastName.trim()) push("last_name", "Last name", "Last name is required.");
          if (!username.trim()) push("username", "Username", "Username is required.");
          if (!buyerContact.trim()) push("contact", "Contact", "Contact is required.");
          break;
        case "address":
          if (shippingOptions.length > 0 && !shippingId)
            push("shipping", "Shipping method", "Please choose a shipping option.");
          for (const f of ADDRESS_FIELDS) {
            if (f.required && !String(address[f.key] ?? "").trim())
              push(`address.${f.key}`, f.label, `${f.label} is required.`);
          }
          break;
        case "payment_instructions":
          if (methods.length > 0) {
            if (!selectedMethod)
              push("payment_method", "Payment method", "Please choose a payment method.");
            else if (paymentLimitErr)
              push("payment_method", "Payment method", paymentLimitErr);
            else if (selectedConfirmation === "hash" && selectedMethod.verification_label) {
              if (!payLater && !verification.trim())
                push(
                  "payment_verification",
                  selectedMethod.verification_label,
                  `${selectedMethod.verification_label} is required.`,
                );
              else if (verification.trim()) {
                // Fix 1 (FIXES.md): shared TXID format check; the
                // server repeats it authoritatively at submit.
                const err = validatePaymentVerification(selectedMethod, verification);
                if (err)
                  push("payment_verification", selectedMethod.verification_label, err);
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
        default:
          if (block.required && FIELD_BLOCK_TYPE_LIST.includes(block.type)) {
            // A price field's seller preset counts as its value (the
            // buyer sees it prefilled; withFieldDefaults records it).
            const v =
              block.type === "price"
                ? answers[block.id] || block.default_value || ""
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
      const map: Record<string, string> = {};
      for (const err of errs) map[err.key] = err.message;
      setFieldErrors(map);
      setSummary(
        errs.length === 1
          ? `Please complete: ${errs[0].label}.`
          : `Please complete: ${errs[0].label} and ${errs.length - 1} more required fields.`,
      );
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
          buyer_first_name: firstName.trim(),
          buyer_last_name: lastName.trim(),
          buyer_username: username.trim().replace(/^@+/, ""),
          buyer_contact: buyerContact.trim(),
          buyer_notes: buyerNotes.trim() || null,
          address: form.blocks.some((b) => b.type === "address") ? address : null,
          answers: withFieldDefaults(form.blocks, effectiveAnswers(form.blocks, answers)),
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
      setPlacedInfo({
        orderNumber: data.order_number ?? null,
        totalCents: data.total_cents ?? displayTotal,
        lines: priced.lines,
        method: selectedMethod,
        verification: selectedMethod
          ? normalizePaymentVerification(selectedMethod, verification)
          : "",
        proofSubmitted: Boolean(proofPath),
        payLater,
        adjustmentSummary: paymentAdjSummary,
      });
      try {
        window.localStorage.removeItem(draftKey);
      } catch {
        // Draft cleanup is best-effort.
      }
      setPlaced(true);
    } catch (err) {
      setSummary(err instanceof Error ? err.message : "Submission failed.");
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
  const inputFlatCls = inputCls.replace("mt-1 ", "");

  if (placed) {
    return (
      <div className={cardCls} style={cardStyle}>
        <p className="text-4xl">✅</p>
        <h2 className="mt-3 text-xl font-bold">Order placed</h2>
        {placedInfo?.orderNumber && (
          <p className="mt-1 text-lg font-bold" style={{ color: accent }}>
            Order {formatOrderNumber(placedInfo.orderNumber)}
          </p>
        )}
        <p className="mt-2 text-neutral-600">
          {form.settings?.success_message ||
            `Thanks, ${firstName || "friend"}. Your order total is ${formatMoney(placedInfo?.totalCents ?? total)}. The seller has been notified and will reach out about payment and delivery.`}
        </p>
        {placedInfo && placedInfo.lines.length > 0 && (
          <div className="mt-4 border-t border-neutral-200 pt-3">
            <ul className="space-y-1 text-sm">
              {placedInfo.lines.map((l) => (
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
              <span>{formatMoney(placedInfo.totalCents)}</span>
            </div>
          </div>
        )}
        {placedInfo?.method && (
          <PaymentMethodSummary
            method={placedInfo.method}
            totalCents={placedInfo.totalCents}
            verification={placedInfo.verification || undefined}
            proofSubmitted={placedInfo.proofSubmitted}
            payLater={placedInfo.payLater}
            adjustmentSummary={placedInfo.adjustmentSummary}
          />
        )}
      </div>
    );
  }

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
        <FieldError message={fieldErrors[block.id]} />
      </div>
    );
  }

  function renderBlock(block: Block) {
    switch (block.type) {
      case "form_header":
        if (coverEnabled) return null; // the cover step already showed it
        return (
          <header key={block.id} className="mb-2" style={blockStyleCss(block.style)}>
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
          <section key={block.id} data-err="products">
            <div className="flex items-center justify-between gap-3 px-1">
              <h2 className="font-semibold">
                Products — {products.length} item{products.length === 1 ? "" : "s"}
              </h2>
              <button
                type="button"
                onClick={() => setProductsOpen((v) => !v)}
                aria-expanded={productsOpen}
                className="rounded-full border border-neutral-300 bg-white px-3 py-1 text-xs font-semibold text-neutral-700"
              >
                {productsOpen ? "Hide ▴" : "Show ▾"}
              </button>
            </div>
            <FieldError message={fieldErrors.products} />
            {productsOpen && (
              <div className="mt-3 space-y-4">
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
                    subtotal={subtotalFor(product.id)}
                  />
                ))}
                {products.length === 0 && (
                  <p className={cardCls} style={cardStyle}>This form has no products yet.</p>
                )}
              </div>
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
            <div className="grid gap-4 sm:grid-cols-2">
              <div data-err="first_name">
                <label className="block text-sm font-medium">
                  First name <span className="text-red-600">*</span>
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
                  Last name <span className="text-red-600">*</span>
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
            <div data-err="contact">
              <label className="block text-sm font-medium">
                Contact (Telegram handle, email, or phone) <span className="text-red-600">*</span>
                <input value={buyerContact} onChange={(e) => { clearError("contact"); setBuyerContact(e.target.value); }} className={inputCls} placeholder="@yourhandle" name="email" autoComplete="email" />
              </label>
              <FieldError message={fieldErrors.contact} />
            </div>
            <div data-err="username">
              <label className="block text-sm font-medium">
                {usernameLabel} <span className="text-red-600">*</span>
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
              <div className="space-y-2" data-err="shipping">
                <p className="text-sm font-medium">Shipping method <span className="text-red-600">*</span></p>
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
              {ADDRESS_FIELDS.map((f) => (
                <div
                  key={f.key}
                  data-err={`address.${f.key}`}
                  className={f.key === "line1" || f.key === "name" ? "sm:col-span-2" : ""}
                >
                  <label className="block text-sm font-medium">
                    {f.label}
                    {f.required && <span className="text-red-600"> *</span>}
                    {f.key === "state" ? (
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
              ))}
            </div>
          </section>
        );
      case "payment_instructions":
        if (!block.text && methods.length === 0) return null;
        return (
          <section key={block.id} className={cardCls} style={cardStyle}>
            <h2 className="font-semibold">How to pay</h2>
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
          <section key={block.id} className={cardCls} style={cardStyle} data-err="payment_proof">
            <h2 className="font-semibold">
              Payment proof {proofRequired && <span className="text-red-600">*</span>}
            </h2>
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
              <p className="mt-1 text-xs text-amber-700">Your cart changed. Apply a code again to refresh the discounts.</p>
            )}
          </section>
        );
      case "confirmation": {
        const checked = answers[block.id] === "yes";
        return (
          <section key={block.id} className={cardCls} style={{ ...cardStyle, ...blockStyleCss(block.style) }} data-err={block.id}>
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
          <section key={block.id} className={cardCls} style={{ ...cardStyle, ...blockStyleCss(block.style) }}>
            {block.heading && <h2 className="font-semibold">{block.heading}</h2>}
            {block.text && (
              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-neutral-700">{block.text}</p>
            )}
          </section>
        );
      case "countdown":
        return (
          <section key={block.id} className={cardCls} style={{ ...cardStyle, ...blockStyleCss(block.style) }}>
            <CountdownBlock
              title={block.heading}
              text={block.text}
              targetMs={countdownTargetMs(block.target_date, block.target_time, block.target_tz)}
            />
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

  const headerBlock = form.blocks.find((b) => b.type === "form_header");

  const coverImage = headerBlock?.image_url || theme.header_image_url;

  const orderForm = (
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

      {draftPhase === "offered" && pendingDraft && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">
            A checkout draft is saved on this device. Resume it only if it is yours.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={resumeDraft}
              className="rounded-lg bg-neutral-900 px-4 py-2 font-semibold text-white hover:bg-neutral-700"
            >
              Resume
            </button>
            <button
              type="button"
              onClick={discardDraft}
              className="rounded-lg border border-amber-400 bg-white px-4 py-2 font-semibold text-amber-900"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {form.blocks.map((block) => (visibleIds.has(block.id) ? renderBlock(block) : null))}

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
        <div className="mt-3 flex gap-2">
          {coverEnabled && (
            <button
              type="button"
              onClick={backToCover}
              className="shrink-0 rounded-xl border border-neutral-600 px-4 py-3 font-semibold text-white hover:bg-neutral-800"
            >
              ← Back
            </button>
          )}
          <button
            type="submit"
            disabled={busy || preview}
            className={`w-full flex-1 py-3 font-semibold text-white disabled:opacity-50 ${manifest ? "mf-btn" : "rounded-xl"}`}
            style={{ backgroundColor: accent }}
          >
            {preview ? "Preview only" : busy ? "Placing order..." : "Place order"}
          </button>
        </div>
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
      {step === 2 && <ScrollButtons />}
    </form>
  );

  if (!coverEnabled) return orderForm;

  // Cover step (EZFormz PTX pattern): the cover card stays in place at the
  // top and the order form expands open underneath it; Back collapses it.
  return (
    <div className="space-y-5" ref={coverTopRef}>
      <StepProgress step={step} accent={accent} />
      <div ref={coverCardRef} className={cardCls} style={cardStyle}>
        {coverImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={coverImage} alt="" className="mb-4 w-full rounded-2xl object-cover" style={{ borderRadius: theme.block_radius }} />
        )}
        {manifest ? (
          <ManifestTitle
            title={headerBlock?.heading || form.title}
            description={headerBlock?.subheading || form.description}
            size="text-3xl"
          />
        ) : (
          <>
            <h1 className="text-2xl font-bold tracking-tight">{headerBlock?.heading || form.title}</h1>
            {(headerBlock?.subheading || form.description) && (
              <p className="mt-2 whitespace-pre-wrap opacity-80">
                {headerBlock?.subheading || form.description}
              </p>
            )}
          </>
        )}
        {step === 1 && (
          <button
            type="button"
            onClick={goToOrderStep}
            className={`mt-5 w-full py-3 font-semibold text-white ${manifest ? "mf-btn" : "rounded-xl"}`}
            style={{ backgroundColor: accent }}
          >
            Next →
          </button>
        )}
      </div>
      <div
        ref={orderRegionRef}
        className="grid scroll-mt-4"
        style={{
          gridTemplateRows: step === 2 ? "1fr" : "0fr",
          transition: "grid-template-rows 500ms ease-in-out",
        }}
      >
        <div className="min-h-0 overflow-hidden">
          <div
            inert={step === 1}
            style={{
              opacity: step === 2 ? 1 : 0,
              transform: step === 2 ? "translateY(0px)" : "translateY(12px)",
              transition: "opacity 500ms ease-in-out, transform 500ms ease-in-out",
              pointerEvents: step === 2 ? undefined : "none",
            }}
          >
            {orderForm}
          </div>
        </div>
      </div>
    </div>
  );
}

function StepProgress({ step, accent }: { step: 1 | 2; accent: string }) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs font-semibold">
        <span>Step {step} of 2</span>
        <span className="opacity-60">{step === 1 ? "Cover" : "Your order"}</span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-neutral-200">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: step === 1 ? "50%" : "100%", backgroundColor: accent }}
        />
      </div>
    </div>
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
  subtotal,
}: {
  product: Product;
  now: Date;
  accent: string;
  cardStyle: React.CSSProperties;
  manifest: boolean;
  qtyFor: (pid: string, v: string | null) => number;
  setLine: (p: Product, v: string | null, qty: number) => void;
  subtotal: number;
}) {
  const hasVariants = product.variants.length > 0;
  const images = productImages(product);
  const base = effectiveBasePrice(product, now);
  const onSale = product.sale_price_cents != null && base === product.sale_price_cents && product.sale_price_cents < product.price_cents;
  const maxQty = product.stock_quantity ?? 999;
  const selected = subtotal > 0;
  const baseQty = qtyFor(product.id, null);
  const chosenVariants = product.variants.filter((v) => qtyFor(product.id, v.id) > 0);
  const fromPrice = hasVariants ? Math.min(...product.variants.map((v) => v.price_cents)) : base;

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

  const selectedStyle: React.CSSProperties = selected
    ? {
        ...cardStyle,
        boxShadow: [cardStyle.boxShadow, `0 0 0 2px ${accent}`]
          .filter(Boolean)
          .join(", "),
      }
    : cardStyle;

  function Stepper({
    qty,
    onQty,
    max = maxQty,
  }: {
    qty: number;
    onQty: (q: number) => void;
    max?: number;
  }) {
    return (
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label="Decrease quantity"
          onClick={() => onQty(Math.max(0, qty - 1))}
          className={`h-9 w-9 rounded-full text-lg font-bold hover:bg-neutral-100 ${manifest ? "mf-chip bg-[#FFF6E8]" : "border border-neutral-300"}`}
        >
          −
        </button>
        <span className="w-6 text-center font-semibold">{qty}</span>
        <button
          type="button"
          aria-label="Increase quantity"
          disabled={qty >= max}
          onClick={() => onQty(qty + 1)}
          className={`h-9 w-9 rounded-full text-lg font-bold hover:bg-neutral-100 disabled:opacity-40 ${manifest ? "mf-chip bg-[#FFF6E8]" : "border border-neutral-300"}`}
        >
          +
        </button>
      </div>
    );
  }

  return (
    <article
      className={`${manifest ? "relative" : ""} overflow-hidden bg-white text-neutral-900`}
      style={selectedStyle}
    >
      {manifest && <ProductStamps onSale={onSale} stock={product.stock_quantity} />}
      {images.length > 0 ? (
        <ProductGallery
          images={images}
          alt={product.name}
          className={`w-full overflow-hidden ${manifest ? "border-b-2 border-[#12263A] bg-[#DCEFFF]" : ""}`}
          imgClassName="h-52 w-full cursor-pointer object-cover sm:h-60"
        />
      ) : (
        <div
          className={`flex h-40 w-full items-center justify-center text-5xl ${manifest ? "border-b-2 border-[#12263A] bg-[#DCEFFF]" : "bg-neutral-100"}`}
        >
          📦
        </div>
      )}
      <div className="p-4 pb-0">
        <div className="min-w-0">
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
            {selected && (
              <span className="ml-2 rounded-full bg-emerald-600 px-2 py-0.5 align-middle text-[11px] font-semibold text-white">
                ✓ In your order
              </span>
            )}
          </h3>
          {product.description && (
            <p className="mt-0.5 line-clamp-2 text-sm text-neutral-500">{product.description}</p>
          )}
          <p className="mt-1 font-semibold" style={{ color: accent }}>
            {hasVariants && <span className="mr-1 text-xs font-normal text-neutral-400">from</span>}
            {formatMoney(fromPrice)}
            {!hasVariants && (product.compare_at_cents ?? 0) > base && (
              <span className="ml-2 font-normal text-neutral-400 line-through">
                {formatMoney(product.compare_at_cents!)}
              </span>
            )}
            {onSale && !hasVariants && !((product.compare_at_cents ?? 0) > base) && (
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

      {hasVariants ? (
        <div className="space-y-2 px-4 pb-2">
          {chosenVariants.map((v) => {
            const qty = qtyFor(product.id, v.id);
            const unit = unitPriceFor(product, v.id, qty, now);
            return (
              <div
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-2"
              >
                <span className="text-sm">
                  <span className="font-medium">{v.name}</span>{" "}
                  <span className="text-neutral-500">· {formatMoney(unit)} each</span>
                </span>
                <span className="flex items-center gap-3">
                  <Stepper
                    qty={qty}
                    onQty={(q) => setLine(product, v.id, q)}
                    max={Math.min(v.stock_quantity ?? maxQty, maxQty)}
                  />
                  <span className="w-16 text-right text-sm font-semibold">
                    {formatMoney(unit * qty)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${v.name}`}
                    onClick={() => setLine(product, v.id, 0)}
                    className="text-sm font-medium text-red-600"
                  >
                    Remove
                  </button>
                </span>
              </div>
            );
          })}
          {chosenVariants.length < product.variants.length && (
            <select
              value=""
              aria-label="Add another option"
              onChange={(e) => {
                const vid = e.target.value;
                if (vid) setLine(product, vid, 1);
              }}
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
            >
              <option value="" disabled>
                {chosenVariants.length === 0 ? "Choose an option" : "Add Another Option"}
              </option>
              {product.variants.map((v) => (
                <option
                  key={v.id}
                  value={v.id}
                  disabled={qtyFor(product.id, v.id) > 0 || variantOutOfStock(v)}
                >
                  {v.name} · {formatMoney(v.price_cents)}
                  {variantStockSuffix(v)}
                  {qtyFor(product.id, v.id) > 0 ? " (added)" : ""}
                </option>
              ))}
            </select>
          )}
        </div>
      ) : (
        <div
          className={`flex items-center justify-between px-4 pb-4 ${manifest ? "mf-tear mx-4 px-0 pt-3" : "pt-1"}`}
        >
          <span className="text-sm text-neutral-500">Quantity</span>
          <Stepper qty={baseQty} onQty={(q) => setLine(product, null, q)} />
        </div>
      )}

      {selected && (
        <div
          className={`flex items-center justify-between px-4 pb-4 text-sm ${hasVariants ? "pt-1" : ""}`}
        >
          <span className="text-neutral-500">Subtotal</span>
          <span className="font-bold" style={{ color: accent }}>
            {formatMoney(subtotal)}
          </span>
        </div>
      )}
    </article>
  );
}
