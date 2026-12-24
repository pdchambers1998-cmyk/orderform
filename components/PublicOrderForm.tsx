"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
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
import { activePageIndexes, pageIndexOfBlock, splitPages } from "@/lib/pages";
import {
  inlineErrorMap,
  validationBanner,
  type FieldErr,
} from "@/lib/field-errors";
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
  FIELD_UPLOAD_ACCEPT,
  FIELD_UPLOAD_TYPES_LINE,
} from "@/lib/file-upload";
import { explicitCardColors, isManifestTheme, MANIFEST, MANIFEST_CARD_STYLE } from "@/lib/themes";
import { normalizePublicImageUrl } from "@/lib/image-url";
import { LoadBar, ManifestTitle, ProductStamps } from "@/components/Manifest";
import {
  AgreementSection,
  CategoryBar,
  CountdownBlock,
  DividerSection,
  FieldError,
  HeadingSection,
  HyperlinkSection,
  ImageChoiceInput,
  ImageSection,
  PRICE_REFERENCE_NOTE,
  PaymentMethodsPanel,
  PaymentMethodSummary,
  ProductGallery,
  ProductGoalBar,
  ProductLinksList,
  ProductTagBadges,
  ProductVolumeLine,
  ProofUpload,
  QuantityControl,
  RatingInput,
  ScrollButtons,
  SectionHeader,
  SliderInput,
  SoldGoalSection,
  US_STATES,
} from "@/components/form-ui";
import {
  DEFAULT_USERNAME_LABEL,
  agreementMissingRequired,
  agreementToggleAnswers,
  effectiveBasePrice,
  formatMoney,
  formatOrderNumber,
  lowStockCount,
  freeShippingOfferCents,
  groupProductsByCategory,
  methodConfirmation,
  paymentMethodPublished,
  pricingTierLabel,
  productImages,
  verificationLabelFor,
  resolveProductDisplay,
  sortProductsTagsFirst,
  unitPriceFor,
  variantBasePrice,
  variantEffectivelyOutOfStock,
  variantPublished,
  variantStock,
  variantStockSuffix,
  variantCoas,
  type Block,
  type BoothForm,
  type PaymentMethod,
  type Product,
  type ProductVariant,
  type Promotion,
  type ResolvedProductDisplay,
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
  // Tranche 2: hidden and calculation are deliberately absent (a hidden
  // field always has its seller-set value; a calculation is computed,
  // never required). Agreement validates in its own switch case.
  "date", "time", "slider", "multi_select", "image_choice", "poll",
];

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
  /** Add Page position when the draft was saved (tranche 2). */
  page?: number;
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
  /** Totals breakdown mirroring the order detail (F10e). */
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  shippingName: string | null;
  paymentAdjCents: number;
}

export default function PublicOrderForm({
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
   * Builder preview: render and interact (quantities, totals, coupon
   * checks) but never place an order. Submit is disabled, proof uploads
   * and reports are inert, and the buyer draft autosave is fully off so a
   * seller's preview never touches a real buyer's saved draft.
   */
  preview?: boolean;
  /**
   * Signed-in buyer's saved checkout info (P1-12): the initial values
   * for the name / contact / address fields. Fully editable; editing
   * here never writes back to the profile. A resumed local draft (the
   * buyer's own explicit action) replaces these values as before.
   */
  prefill?: CheckoutPrefill | null;
  /** Sold goal counts from product_sold_counts; null = no goal bars. */
  soldCounts?: SoldCounts | null;
}) {
  const theme = form.theme;
  const accent = theme.primary_color;
  const manifest = isManifestTheme(theme);
  const [lines, setLines] = useState<Record<string, CartLine>>({});
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [firstName, setFirstName] = useState(prefill?.first_name ?? "");
  const [lastName, setLastName] = useState(prefill?.last_name ?? "");
  const [username, setUsername] = useState("");
  const [buyerContact, setBuyerContact] = useState(prefill?.contact ?? "");
  // Name & Email completeness (builder rebuild): the optional display
  // name (stored on the answers record) and the confirm-email echo.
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
  const [collapsedCats, setCollapsedCats] = useState<ReadonlySet<string>>(new Set());
  function toggleCategory(key: string) {
    setCollapsedCats((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  function jumpToCategory(key: string, anchorId: string) {
    setCollapsedCats((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.getElementById(anchorId)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }),
    );
  }
  const [selectedMethodId, setSelectedMethodId] = useState<string | null>(null);
  const [verification, setVerification] = useState("");
  const coverEnabled = Boolean(form.settings?.cover_step);
  const coverBig = form.settings?.cover_size === "big";
  const [step, setStep] = useState<1 | 2>(coverEnabled ? 1 : 2);
  // Cover-step expand (reference-form pattern): the cover card stays mounted at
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
  // Product Display settings (P1-10): style, image size, low-stock
  // threshold, quantity style, resolved once for every product card.
  const productDisplay = resolveProductDisplay(form.settings);
  const selectedConfirmation = selectedMethod ? methodConfirmation(selectedMethod) : null;
  const customerBlock = form.blocks.find((b) => b.type === "customer_info");
  const usernameLabel = customerBlock?.username_label || DEFAULT_USERNAME_LABEL;
  // Name & Email completeness toggles; no block = the legacy shape.
  const ciCfg = customerBlock ? customerInfoConfig(customerBlock) : null;
  const buyerName =
    `${firstName.trim()} ${lastName.trim()}`.trim() ||
    displayName.trim() ||
    username.trim().replace(/^@+/, "") ||
    buyerContact.trim();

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
  // F7: without a moq_progress block the minimum is invisible until
  // the submit error, so the products section carries a plain note.
  const hasMoqProgressBlock = form.blocks.some((b) => b.type === "moq_progress");
  // Free-shipping offer (#35): announced in the products section
  // whenever the policy is on, not just revealed in the totals once
  // the threshold is met.
  const freeShipOffer = freeShippingOfferCents(form.settings?.sale);

  // Calculation fields (tranche 2): the answers other logic sees are
  // enriched with every visible calculation's computed value, so a
  // calculation can feed conditions and other calculations live. The
  // raw `answers` state stays what the buyer typed.
  //
  // F5: the calculation runs over the DEFAULT-FILLED answers, not the
  // raw ones. A price field's seller preset and a slider's resting
  // start value are what the buyer SEES in those fields, but they are
  // not in the raw answers until the buyer types/drags - so a
  // calculation sourced from them read its sources as absent (a
  // product over present sources only) and stayed stale or wrong
  // until every source had been touched. Filling defaults first
  // makes any single input change recompute from the same values the
  // buyer sees, and the submit route now stores the same pipeline.
  const enrichedAnswers = useMemo(
    () => withCalculationAnswers(form.blocks, withFieldDefaults(form.blocks, answers)),
    [form.blocks, answers],
  );

  // Conditional visibility (P0-8): the shared engine decides which
  // blocks show for the current answers. Hidden blocks render nothing,
  // skip validation, and their answers are pruned from the submit
  // payload (effectiveAnswers); the server re-runs the same engine.
  const visibleIds = useMemo(
    () => visibleBlockIds(form.blocks, enrichedAnswers),
    [form.blocks, enrichedAnswers],
  );

  // Order-notes placement (builder rebuild, Address panel): the notes
  // field historically rides in Name & Email. An address block can
  // claim it (show_order_notes = true, notes render in the address
  // card instead) or dismiss it (false on the only address block,
  // notes render nowhere). Unset keeps the legacy placement.
  const addressBlock = form.blocks.find((b) => b.type === "address");
  const notesPlacement: "customer_info" | "address" | "none" =
    addressBlock && addressBlock.show_order_notes === true
      ? "address"
      : addressBlock && addressBlock.show_order_notes === false
        ? "none"
        : "customer_info";
  const shippingRequired = form.settings?.shipping_required !== false;

  // Hidden fields (tranche 2): never rendered; their value comes from
  // the buyer's URL when it carries the configured parameter, else the
  // seller's fixed value. Filled once on mount (the URL does not change
  // during checkout); the fixed-value fallback also runs server-side
  // via withFieldDefaults, so the recorded value matches either way.
  const hiddenBlockIds = useMemo(
    () => new Set(form.blocks.filter((b) => b.type === "hidden").map((b) => b.id)),
    [form.blocks],
  );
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

  // Add Page pagination (tranche 2): page_break blocks split the form
  // into pages (lib/pages.ts). Only ACTIVE pages (at least one visible
  // block) are navigable: a page whose blocks are all hidden by
  // conditions is skipped. With no breaks there is exactly one page
  // and the form renders exactly as before.
  const pages = useMemo(() => splitPages(form.blocks), [form.blocks]);
  const paginated = pages.length > 1;
  // Front page blocks: blocks placed before the Products block are the
  // booth's front page (shipping terms, research-use disclosure, the
  // acknowledgment). With the cover step on, they render on the cover
  // step under the cover card instead of inside the order form, and
  // required agreement items / confirmation blocks among them gate the
  // cover's Next button. Their answers live in the same answers state,
  // so the acknowledgment is recorded with the order and validated at
  // submit exactly as if it sat in the form body.
  const frontBlocks = useMemo(() => {
    if (!coverEnabled) return [] as Block[];
    const idx = form.blocks.findIndex((b) => b.type === "products");
    if (idx < 0) return [] as Block[];
    const front = form.blocks
      .slice(0, idx)
      .filter(
        (b) => b.type !== "form_header" && b.type !== "hidden" && b.type !== "page_break",
      );
    // The front page pattern only engages when the seller actually
    // put a gate up front (an agreement or confirmation block). A
    // booth with only info panels before Products keeps the classic
    // cover, with those panels inside the order form as before.
    return front.some((b) => b.type === "agreement" || b.type === "confirmation")
      ? front
      : ([] as Block[]);
  }, [coverEnabled, form.blocks]);
  const frontBlockIds = useMemo(
    () => new Set(frontBlocks.map((b) => b.id)),
    [frontBlocks],
  );
  const [pageIdx, setPageIdx] = useState(0);
  const activePages = useMemo(
    () => activePageIndexes(pages, visibleIds),
    [pages, visibleIds],
  );
  const page = activePages.includes(pageIdx) ? pageIdx : (activePages[0] ?? 0);
  const pagePos = Math.max(0, activePages.indexOf(page));
  const isLastPage = activePages.length === 0 || pagePos >= activePages.length - 1;
  const formTopRef = useRef<HTMLFormElement>(null);

  function scrollToFormTop() {
    window.setTimeout(() => {
      formTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }
  function goNextPage() {
    const errs = validate(pages[page]);
    if (errs.length > 0) {
      showErrors(errs);
      return;
    }
    setFieldErrors({});
    setSummary(null);
    const next = activePages[pagePos + 1];
    if (next != null) {
      setPageIdx(next);
      scrollToFormTop();
    }
  }
  function goPrevPage() {
    const prev = activePages[pagePos - 1];
    if (prev != null) {
      setPageIdx(prev);
      scrollToFormTop();
    }
  }

  const draftShape: DraftShape = useMemo(
    () => ({
      lines, shippingId, selectedMethodId, verification,
      // Hidden-field values are deterministic (URL / seller-set), so
      // they never ride in a draft; the mount fill restores them.
      answers: Object.fromEntries(
        Object.entries(answers).filter(([k]) => !hiddenBlockIds.has(k)),
      ),
      firstName, lastName, username, buyerContact, buyerNotes, address, couponInput,
      appliedCodes: appliedCoupons.map((c) => c.code),
      page: pageIdx,
    }),
    [lines, shippingId, selectedMethodId, verification, answers, hiddenBlockIds, firstName, lastName, username, buyerContact, buyerNotes, address, couponInput, appliedCoupons, pageIdx],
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
    setPageIdx(typeof d.page === "number" ? d.page : 0);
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
  /**
   * Validate the whole form, or one Add Page page when scopeBlocks is
   * given (Next cannot advance past an invalid required field on the
   * current page; submit validates everything and routes the buyer
   * back to the first page holding an error).
   */
  function validate(scopeBlocks?: Block[]): FieldErr[] {
    const scope = scopeBlocks ? new Set(scopeBlocks.map((b) => b.id)) : null;
    const errs: FieldErr[] = [];
    const push = (key: string, label: string, message: string) =>
      errs.push({ key, label, message });
    for (const block of form.blocks) {
      if (scope && !scope.has(block.id)) continue;
      if (!visibleIds.has(block.id)) continue; // hidden blocks never trap the buyer
      switch (block.type) {
        case "products":
          if (items.length === 0)
            push("products", "Products", "Add at least one product to your order.");
          else if (moq > 0 && priced.total_quantity < moq)
            push("products", "Products", `This form needs a minimum of ${moq} items.`);
          break;
        case "customer_info": {
          // Name & Email completeness (builder rebuild): only the
          // fields the block shows can be required, and the block's
          // own Required toggle rules them all.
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
            // Payment Info Required toggle off: choosing a method is
            // the buyer's choice; a chosen method's own rules (limit,
            // TXID) still apply below.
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

  /** The block id an error key belongs to (for Add Page error routing). */
  function blockIdForErrorKey(key: string): string | null {
    if (form.blocks.some((b) => b.id === key)) return key;
    if (key === "products")
      return form.blocks.find((b) => b.type === "products")?.id ?? null;
    if (["first_name", "last_name", "username", "contact"].includes(key))
      return form.blocks.find((b) => b.type === "customer_info")?.id ?? null;
    if (key === "shipping" || key.startsWith("address."))
      return form.blocks.find((b) => b.type === "address")?.id ?? null;
    if (key === "payment_proof")
      return form.blocks.find((b) => b.type === "payment_proof")?.id ?? null;
    if (key.startsWith("payment_"))
      return form.blocks.find((b) => b.type === "payment_instructions")?.id ?? null;
    return null;
  }

  function showErrors(errs: FieldErr[]) {
    // Fix 5 (FIXES.md): one message per failure. Every error renders
    // inline at its field; the bar banner is a roll-up that only
    // appears for 2+ errors (lib/field-errors.ts decides).
    setFieldErrors(inlineErrorMap(errs));
    setSummary(validationBanner(errs));
    // Add Page: if the first error lives on another page, go there.
    if (paginated) {
      const owner = blockIdForErrorKey(errs[0].key);
      const target = owner ? pageIndexOfBlock(pages, owner) : -1;
      if (target >= 0 && target !== page) setPageIdx(target);
    }
    const firstKey = errs[0].key;
    window.setTimeout(() => {
      document
        .querySelector(`[data-err="${firstKey}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Preview is hard-blocked here as well as at the disabled button:
    // /api/submit is never called from a preview render.
    if (preview) return;
    const errs = validate();
    if (errs.length > 0) {
      showErrors(errs);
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
          // The split identity fields are only sent when the Name &
          // Email block shows them: the route's parity check keys off
          // their presence, so a hidden field must not arrive as "".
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
          // Pipeline: prune hidden blocks' answers, recompute the
          // calculation values from what remains, then fill seller
          // defaults (price/date/time/slider/hidden). The server runs
          // the same pipeline authoritatively.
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
  // min-w-0 + box-border (FIXES.md fix 3): native date/time inputs
  // carry an intrinsic minimum width that otherwise forces them past
  // the card's right edge at narrow widths; every native input, select
  // and textarea in this renderer shares this class, so one fix covers
  // them all.
  const inputCls = manifest
    ? "mt-1 w-full min-w-0 box-border rounded-xl border-2 border-[#12263A] px-3 py-2 bg-[#FFF6E8] text-neutral-900"
    : "mt-1 w-full min-w-0 box-border rounded-lg border border-neutral-300 px-3 py-2 bg-white text-neutral-900";
  const inputFlatCls = inputCls.replace("mt-1 ", "");

  if (placed) {
    return (
      <div className={cardCls} style={cardStyle}>
        <p className="text-4xl">✅</p>
        <h2 className="mt-3 text-xl font-bold">{form.settings?.thank_you_heading || "Order placed"}</h2>
        {placedInfo?.orderNumber && (
          <p className="mt-1 text-lg font-bold" style={{ color: accent }}>
            Order {formatOrderNumber(placedInfo.orderNumber)}
          </p>
        )}
        <p className="mt-2 text-neutral-600">
          {form.settings?.success_message ||
            (placedInfo?.verification?.trim() || placedInfo?.proofSubmitted
              ? // F10e: payment was submitted WITH the order; never
                // tell the buyer the seller will "reach out about
                // payment" they have already made.
                `Thanks, ${firstName || "friend"}. Your order total is ${formatMoney(placedInfo?.totalCents ?? total)}. Your payment was submitted with your order; the seller will confirm it shortly and reach out about delivery.`
              : `Thanks, ${firstName || "friend"}. Your order total is ${formatMoney(placedInfo?.totalCents ?? total)}. The seller has been notified and will reach out about payment and delivery.`)}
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
            <dl className="mt-2 space-y-1 border-t border-neutral-200 pt-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-neutral-600">Subtotal</dt>
                <dd>{formatMoney(placedInfo.subtotalCents)}</dd>
              </div>
              {placedInfo.discountCents > 0 && (
                <div className="flex justify-between">
                  <dt className="text-neutral-600">Discounts</dt>
                  <dd>-{formatMoney(placedInfo.discountCents)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-neutral-600">
                  Shipping{placedInfo.shippingName ? ` (${placedInfo.shippingName})` : ""}
                </dt>
                <dd>{formatMoney(placedInfo.shippingCents)}</dd>
              </div>
              {placedInfo.paymentAdjCents !== 0 && (
                <div className="flex justify-between">
                  <dt className="text-neutral-600">
                    {placedInfo.paymentAdjCents > 0 ? "Payment fee" : "Payment discount"}
                  </dt>
                  <dd>
                    {placedInfo.paymentAdjCents > 0 ? "+" : "-"}
                    {formatMoney(Math.abs(placedInfo.paymentAdjCents))}
                  </dd>
                </div>
              )}
              <div className="flex justify-between border-t border-neutral-200 pt-2 text-base font-bold">
                <dt>Total</dt>
                <dd>{formatMoney(placedInfo.totalCents)}</dd>
              </div>
            </dl>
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

  function renderBlock(block: Block, grouped = false, onCover = false) {
    // Merge groups (builder rebuild): a grouped block renders inside
    // the group's shared container, so its own card chrome and body
    // heading are suppressed; its block style still applies.
    const wrapCls = grouped ? "" : cardCls;
    const wrapStyle = grouped
      ? blockStyleCss(block.style)
      : { ...cardStyle, ...blockStyleCss(block.style) };
    // Front page blocks render on the cover step, not in the form.
    if (coverEnabled && !onCover && frontBlockIds.has(block.id)) return null;
    switch (block.type) {
      case "form_header": {
        if (coverEnabled) return null; // the cover step already showed it
        const sizeCls =
          block.header_size === "small"
            ? "text-xl"
            : block.header_size === "large"
              ? "text-3xl"
              : "text-2xl";
        const manifestSize =
          block.header_size === "small"
            ? "text-2xl"
            : block.header_size === "large"
              ? "text-4xl"
              : "text-3xl";
        const alignCls =
          block.header_align === "center"
            ? "text-center"
            : block.header_align === "right"
              ? "text-right"
              : "";
        return (
          <header
            key={block.id}
            className={`mb-2 ${alignCls}`}
            style={{
              ...blockStyleCss(block.style),
              ...(block.header_align ? { textAlign: block.header_align } : {}),
            }}
          >
            {block.image_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={normalizePublicImageUrl(block.image_url)} alt="" className="mb-4 w-full rounded-2xl object-cover" style={{ borderRadius: theme.block_radius }} />
            )}
            {block.show_logo && block.logo_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={normalizePublicImageUrl(block.logo_url)}
                alt=""
                className={`mb-3 h-14 w-auto ${block.header_align === "center" ? "mx-auto" : block.header_align === "right" ? "ml-auto" : ""}`}
              />
            )}
            {manifest ? (
              <ManifestTitle
                title={block.heading || form.title}
                description={block.subheading || form.description}
                size={manifestSize}
              />
            ) : (
              <>
                <h1 className={`${sizeCls} font-bold tracking-tight`}>{block.heading || form.title}</h1>
                {(block.subheading || form.description) && (
                  <p className="mt-2 whitespace-pre-wrap opacity-80">
                    {block.subheading || form.description}
                  </p>
                )}
              </>
            )}
          </header>
        );
      }
      case "products": {
        const productGroups = groupProductsByCategory(
          sortProductsTagsFirst(products, productDisplay.tags_first),
        );
        const jumpGroups = productGroups.filter((g) => g.heading);
        return (
          <section key={block.id} data-err="products">
            <div className="flex items-center justify-between gap-3 px-1">
              <h2 className="font-semibold">
                {block.label || "Products"} — {products.length} item{products.length === 1 ? "" : "s"}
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
            {moq > 0 && !hasMoqProgressBlock && (
              <p className="mt-2 px-1 text-sm font-medium text-neutral-600">
                Minimum order: {moq} item{moq === 1 ? "" : "s"}
              </p>
            )}
            {freeShipOffer != null && (
              <p className="mt-2 px-1 text-sm font-medium text-neutral-600">
                Free shipping on orders of {formatMoney(freeShipOffer)} or more.
              </p>
            )}
            {productsOpen && (
              <div className="mt-3 space-y-4">
                {jumpGroups.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2 px-1">
                    <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                      Jump to:
                    </span>
                    {jumpGroups.map((group) => {
                      const key = group.category ?? "__uncategorized";
                      const anchorId = `section-${(group.category ?? "other").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => jumpToCategory(key, anchorId)}
                          className="rounded-full px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-white"
                          style={{ backgroundColor: accent }}
                        >
                          {group.heading} ↓
                        </button>
                      );
                    })}
                  </div>
                )}
                {productGroups.map((group) => {
                  const key = group.category ?? "__uncategorized";
                  const anchorId = `section-${(group.category ?? "other").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
                  const collapsed = collapsedCats.has(key);
                  return (
                    <div key={key} id={anchorId} className="scroll-mt-4 space-y-4">
                      {group.heading && (
                        <CategoryBar
                          label={group.heading}
                          accent={accent}
                          collapsible
                          collapsed={collapsed}
                          onToggle={() => toggleCategory(key)}
                        />
                      )}
                      {!collapsed &&
                        group.products.map((product) => (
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
                            display={productDisplay}
                            soldCount={soldCounts ? (soldCounts[product.id] ?? 0) : undefined}
                          />
                        ))}
                    </div>
                  );
                })}
                {products.length === 0 && (
                  <p className={cardCls} style={cardStyle}>This form has no products yet.</p>
                )}
              </div>
            )}
          </section>
        );
      }
      case "moq_progress": {
        // Per-product Sold goal section (audit rows 15-16): renders
        // when at least one product has a goal and counts loaded;
        // with no goals it contributes nothing, exactly like the
        // reference (the block alone is no public change). The cart
        // load bar is our booth-wide MOQ behavior, unchanged when
        // there are no goals; when goals take the block's Title /
        // Helper Text for their section, the cart bar falls back to
        // its computed labels.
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
                className="w-full min-w-0 box-border rounded-lg border border-neutral-300 px-3 py-2 uppercase"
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
              <div className="mt-1 space-y-4 text-sm leading-6 text-neutral-700">
                {block.text.split(/\n[ \t]*\n/).map((para, i) => (
                  <p key={i} className="whitespace-pre-wrap">
                    {para}
                  </p>
                ))}
              </div>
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
        // A boundary marker: splitPages() already consumed it.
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
        // Field blocks style themselves inside renderFieldBlock, so
        // the wrapper carries only the card (or nothing, grouped).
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
   * Render one page's visible blocks, wrapping merge groups (runs of
   * consecutive blocks sharing a group_id) in ONE container with the
   * group name as its only heading (audit effect row 6).
   */
  function renderPageBlocks(pageBlocks: Block[], onCover = false) {
    const visible = pageBlocks.filter((b) => visibleIds.has(b.id));
    return groupRuns(visible).map((run) => {
      if (run.groupId && run.blocks.length > 1) {
        return (
          <div key={run.groupId} className={`${cardCls} space-y-5`} style={cardStyle}>
            {run.blocks[0].group_name && (
              <h2 className="font-semibold">{run.blocks[0].group_name}</h2>
            )}
            {run.blocks.map((b) => renderBlock(b, true, onCover))}
          </div>
        );
      }
      return run.blocks.map((b) => renderBlock(b, false, onCover));
    });
  }

  const headerBlock = form.blocks.find((b) => b.type === "form_header");

  const coverImage = normalizePublicImageUrl(headerBlock?.image_url || theme.header_image_url) || undefined;

  const orderForm = (
    <form onSubmit={onSubmit} className="flex flex-col" style={{ gap: theme.section_spacing ?? 20 }} ref={formTopRef}>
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

      {/* Add Page: only the current page's blocks render. Without page
          breaks there is one page holding every block, as before. */}
      {renderPageBlocks(pages[page])}

      {paginated && !isLastPage && (
        <div className="rounded-2xl bg-neutral-900 p-4 text-white shadow-lg">
          <div className="flex items-center justify-between text-sm font-medium">
            <span>
              Page {pagePos + 1} of {activePages.length}
            </span>
            <span className="text-neutral-400">More on the next page</span>
          </div>
          {summary && (
            <p className="mt-3 rounded-lg bg-red-600/90 px-3 py-2 text-sm font-medium text-white" role="alert">
              {summary}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            {pagePos > 0 && (
              <button
                type="button"
                onClick={goPrevPage}
                className="shrink-0 rounded-xl border border-neutral-600 px-4 py-3 font-semibold text-white hover:bg-neutral-800"
              >
                ← Previous
              </button>
            )}
            <button
              type="button"
              onClick={goNextPage}
              className={`w-full flex-1 py-3 font-semibold text-white ${manifest ? "mf-btn" : "rounded-xl"}`}
              style={{ backgroundColor: accent }}
            >
              Next →
            </button>
          </div>
        </div>
      )}

      {(!paginated || isLastPage) && (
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
          {coverEnabled && !(paginated && pagePos > 0) && (
            <button
              type="button"
              onClick={backToCover}
              className="shrink-0 rounded-xl border border-neutral-600 px-4 py-3 font-semibold text-white hover:bg-neutral-800"
            >
              ← Back
            </button>
          )}
          {paginated && pagePos > 0 && (
            <button
              type="button"
              onClick={goPrevPage}
              className="shrink-0 rounded-xl border border-neutral-600 px-4 py-3 font-semibold text-white hover:bg-neutral-800"
            >
              ← Previous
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
        {paginated && (
          <p className="mt-2 text-center text-xs text-neutral-400">
            Page {pagePos + 1} of {activePages.length}
          </p>
        )}
        <p className="mt-2 text-center text-xs text-neutral-400">
          You pay the seller directly, never through BoothForm. Add your proof or transaction ID where asked, and the seller confirms your order.
        </p>
      </div>
      )}

      <footer className="flex items-center justify-between pb-4 text-xs opacity-70">
        <span>
          {theme.powered_by && (
            <>
              Powered by <span className="font-semibold">BoothForm</span>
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

  // The front page gate: required agreement items and confirmation
  // blocks on the front page must be answered before Next proceeds.
  // Mirrors the submit validation for the same blocks.
  const frontGateMissing = frontBlocks.some((b) =>
    b.type === "agreement"
      ? agreementMissingRequired(b, answers).length > 0
      : b.type === "confirmation"
        ? answers[b.id] !== "yes"
        : false,
  );

  if (!coverEnabled) return orderForm;

  // Cover step (reference-form pattern): the cover card stays in place at the
  // top and the order form expands open underneath it; Back collapses it.
  return (
    <div className="space-y-5" ref={coverTopRef}>
      <StepProgress step={step} accent={accent} firstLabel={frontBlocks.length > 0 ? "Shipping & terms" : undefined} />
      <div ref={coverCardRef} className={cardCls} style={cardStyle}>
        {coverImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={coverImage} alt="" className={coverBig ? "mb-4 aspect-[3/2] w-full rounded-2xl object-cover object-[center_25%]" : "mb-4 w-full rounded-2xl object-cover"} style={{ borderRadius: theme.block_radius }} />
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
        {step === 1 && frontBlocks.length === 0 && (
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
      {step === 1 && frontBlocks.length > 0 && (
        <div className="space-y-5">{renderPageBlocks(frontBlocks, true)}</div>
      )}
      {step === 1 && frontBlocks.length > 0 && (
        <div>
          <button
            type="button"
            onClick={goToOrderStep}
            disabled={frontGateMissing}
            className={`w-full py-3 font-semibold text-white ${manifest ? "mf-btn" : "rounded-xl"} ${frontGateMissing ? "opacity-50" : ""}`}
            style={{ backgroundColor: accent }}
          >
            Next →
          </button>
          {frontGateMissing && (
            <p className="mt-2 text-center text-xs opacity-70">
              Please read and check the acknowledgment above to continue.
            </p>
          )}
        </div>
      )}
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

function StepProgress({ step, accent, firstLabel }: { step: 1 | 2; accent: string; firstLabel?: string }) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs font-semibold">
        <span>Step {step} of 2</span>
        <span className="opacity-60">{step === 1 ? (firstLabel ?? "Cover") : "Your order"}</span>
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
  display,
  soldCount,
}: {
  product: Product;
  now: Date;
  accent: string;
  cardStyle: React.CSSProperties;
  manifest: boolean;
  qtyFor: (pid: string, v: string | null) => number;
  setLine: (p: Product, v: string | null, qty: number) => void;
  subtotal: number;
  display: ResolvedProductDisplay;
  /** Units sold toward the product's Sold goal; undefined = counts unavailable, no bar. */
  soldCount?: number;
}) {
  // Unpublished variants are not offered (P1-10): every variant list
  // below runs over the published set only.
  const variants = product.variants.filter(variantPublished);
  const hasVariants = variants.length > 0;
  const images = productImages(product);
  const base = effectiveBasePrice(product, now);
  const onSale = product.sale_price_cents != null && base === product.sale_price_cents && product.sale_price_cents < product.price_cents;
  const maxQty = product.stock_quantity ?? 999;
  const selected = subtotal > 0;
  const baseQty = qtyFor(product.id, null);
  const fromPrice = hasVariants
    ? Math.min(...variants.map((v) => variantBasePrice(v, now)))
    : base;
  const lowCount = lowStockCount(product.stock_quantity, display.low_stock_threshold);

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

  /** A variant line's quantity cap: its stock, the product's stock, and MAX/ORDER, whichever is tightest. */
  function variantMax(v: ProductVariant): number {
    return Math.min(
      variantStock(v) ?? maxQty,
      maxQty,
      v.max_per_order != null && v.max_per_order > 0 ? v.max_per_order : 999,
    );
  }

  // Size dropdown (P1-10, Specimen fix round): the list layout always
  // renders one option picker per variant product, on the card. The
  // selection starts at the variant already in the order, else the
  // first published in-stock variant; switching moves the quantity.
  const [dropdownVariantId, setDropdownVariantId] = useState<string | null>(() => {
    const chosen = variants.find((v) => qtyFor(product.id, v.id) > 0);
    const firstOpen = variants.find((v) => !variantEffectivelyOutOfStock(v, product.stock_quantity));
    return chosen?.id ?? firstOpen?.id ?? variants[0]?.id ?? null;
  });
  const dropdownVariant = variants.find((v) => v.id === dropdownVariantId) ?? null;
  function chooseDropdownVariant(vid: string) {
    const next = variants.find((v) => v.id === vid) ?? null;
    if (!next || next.id === dropdownVariantId) return;
    const prevQty = dropdownVariant ? qtyFor(product.id, dropdownVariant.id) : 0;
    if (dropdownVariant && prevQty > 0) setLine(product, dropdownVariant.id, 0);
    setDropdownVariantId(next.id);
    if (prevQty > 0) setLine(product, next.id, Math.min(prevQty, variantMax(next)));
  }

  // Image Size (P1-10): unset keeps the card's legacy gallery height.
  const galleryImgCls =
    display.image_size === "small"
      ? "h-[120px] w-full cursor-pointer object-cover object-[center_30%]"
      : display.image_size === "medium"
        ? "h-[200px] w-full cursor-pointer object-cover object-[center_30%]"
        : display.image_size === "large"
          ? "h-[320px] w-full cursor-pointer object-cover object-[center_30%]"
          : display.image_size === "square"
            ? "aspect-square w-full cursor-pointer object-cover object-[center_30%]"
            : display.image_size === "original"
              ? "h-auto w-full cursor-pointer"
              : `h-52 w-full cursor-pointer object-cover object-[center_30%] sm:h-60`;

  /** The variant's bulk-tier hint line ("Bulk: Buy 5 = 10% off"), or null. */
  function bulkHint(v: ProductVariant): string | null {
    const tiers = (v.bulk_tiers ?? []).filter((t) => t.min_qty > 0 && t.value > 0);
    if (tiers.length === 0) return null;
    const text = tiers
      .map((t) =>
        t.kind === "percent"
          ? `Buy ${t.min_qty} = ${t.value}% off`
          : t.kind === "fixed_each"
            ? `Buy ${t.min_qty} = ${formatMoney(t.value)} off each`
            : `Buy ${t.min_qty} = ${formatMoney(t.value)} off the line`,
      )
      .join(" · ");
    return `Bulk: ${text}`;
  }

  return (
    <article
      className={`${manifest ? "relative" : ""} overflow-hidden bg-white text-neutral-900`}
      style={selectedStyle}
    >
      {manifest && <ProductStamps onSale={onSale} stock={product.stock_quantity} />}
      {images.length > 0 && (
        <ProductGallery
          images={images}
          alt={product.name}
          className={`w-full overflow-hidden ${manifest ? "border-b-2 border-[#12263A] bg-[#DCEFFF]" : ""}`}
          imgClassName={galleryImgCls}
        />
      )}
      <div className="p-4 pb-0">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold leading-snug">
            <span>{product.name}</span>
            {product.label && (
              <span
                className="inline-block shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
                style={{ backgroundColor: accent }}
              >
                {product.label}
              </span>
            )}
            <ProductTagBadges product={product} accent={accent} show={display.show_tags} />
            {selected && (
              <span className="inline-block shrink-0 whitespace-nowrap rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                ✓ In your order
              </span>
            )}
          </h3>
          <ProductVolumeLine product={product} />
          {product.description && (
            <p className="mt-0.5 text-sm text-neutral-500">{product.description}</p>
          )}
          <ProductLinksList product={product} />
          {!(hasVariants && dropdownVariant) && (
          <p className="mt-1 font-semibold" style={{ color: accent }}>
            {hasVariants && !dropdownVariant && (
              <span className="mr-1 text-xs font-normal text-neutral-400">from</span>
            )}
            {formatMoney(
              hasVariants && dropdownVariant
                ? variantBasePrice(dropdownVariant, now)
                : fromPrice,
            )}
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
          )}
          {countdown && <p className="text-xs font-medium text-red-600">{countdown}</p>}
          {product.pricing_tiers.length > 0 && (
            <p className="text-xs text-neutral-500">
              Bulk: {product.pricing_tiers.map((t) => pricingTierLabel(t)).join(" · ")}
            </p>
          )}
          {manifest ? (
            product.stock_quantity != null &&
            (product.stock_quantity === 0 ? (
              <p className="text-xs font-bold" style={{ color: MANIFEST.ink }}>
                None left on the dock.
              </p>
            ) : display.low_stock_threshold == null ? (
              product.stock_quantity <= 25 ? (
                <div className="mt-2 max-w-[220px]">
                  <LoadBar
                    value={product.stock_quantity}
                    max={25}
                    label={`Left ${product.stock_quantity}`}
                  />
                </div>
              ) : (
                <p className="text-xs text-neutral-500">{product.stock_quantity} on the dock</p>
              )
            ) : lowCount != null ? (
              <div className="mt-2 max-w-[220px]">
                <LoadBar
                  value={lowCount}
                  max={Math.max(display.low_stock_threshold, 1)}
                  label={`Left ${lowCount}`}
                />
              </div>
            ) : null)
          ) : null}
          <ProductGoalBar
            product={product}
            sold={soldCount}
            accent={accent}
            manifest={manifest}
            className="mt-3 max-w-[320px]"
          />
        </div>
      </div>

      {hasVariants ? (
        <div className="space-y-2 px-4 pb-2">
          <div className="rounded-lg border border-neutral-200 px-3 py-2">
            <label className="block">
              <select
                value={dropdownVariant?.id ?? ""}
                aria-label="Size"
                onChange={(e) => chooseDropdownVariant(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
              >
                {variants.map((v) => (
                  <option
                    key={v.id}
                    value={v.id}
                    disabled={variantEffectivelyOutOfStock(v, product.stock_quantity)}
                  >
                    {v.name} · {formatMoney(variantBasePrice(v, now))}
                    {variantStockSuffix(v, display.low_stock_threshold, product.stock_quantity)}
                  </option>
                ))}
              </select>
            </label>
            {dropdownVariant && (
              <div className="mt-2 flex items-center justify-between">
                <QuantityControl
                  qty={qtyFor(product.id, dropdownVariant.id)}
                  max={variantMax(dropdownVariant)}
                  style={display.quantity_style}
                  manifest={manifest}
                  onQty={(q) => setLine(product, dropdownVariant.id, q)}
                  ariaLabel={`Quantity for ${dropdownVariant.name}`}
                />
                <span className="text-sm font-semibold">
                  {formatMoney(
                    unitPriceFor(product, dropdownVariant.id, qtyFor(product.id, dropdownVariant.id), now) *
                      qtyFor(product.id, dropdownVariant.id),
                  )}
                </span>
              </div>
            )}
          </div>
          {dropdownVariant?.note?.trim() && (
            <p className="text-xs text-neutral-500">{dropdownVariant.note.trim()}</p>
          )}
          {dropdownVariant &&
            variantCoas(dropdownVariant).map((c, i) => {
              const label = [c.batch ? `Batch ${c.batch}` : null, c.vendor ?? null]
                .filter(Boolean)
                .join(" · ");
              return (
                <p key={i} className="text-xs text-neutral-500">
                  {label ? <>{label} · </> : null}
                  {c.url ? (
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      View COA
                    </a>
                  ) : (
                    "COA not available"
                  )}
                </p>
              );
            })}
          {dropdownVariant && bulkHint(dropdownVariant) && (
            <p className="text-xs text-neutral-500">{bulkHint(dropdownVariant)}</p>
          )}
        </div>
      ) : (
        <div
          className={`flex items-center justify-between px-4 pb-4 ${manifest ? "mf-tear mx-4 px-0 pt-3" : "pt-1"}`}
        >
          <span className="text-sm text-neutral-500">Quantity</span>
          <QuantityControl
            qty={baseQty}
            max={maxQty}
            style={display.quantity_style}
            manifest={manifest}
            onQty={(q) => setLine(product, null, q)}
            ariaLabel={`Quantity for ${product.name}`}
          />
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
