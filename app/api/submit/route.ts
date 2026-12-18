import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/client";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import {
  parseSavedBuyerInfo,
  savedInfoFromCheckout,
  savedInfoIsEmpty,
} from "@/lib/saved-info";
import { notifyNewSubmission } from "@/lib/notify";
import { isRateLimited } from "@/lib/rate-limit";
import { priceOrder, type CartItemInput } from "@/lib/pricing";
import {
  MAX_COUPON_CODES,
  normalizeCouponCodes,
  type CouponAdjustResult,
} from "@/lib/coupons";
import { applyOrderCoupons, loadCouponHistory } from "@/lib/coupons-server";
import { effectiveAnswers, visibleBlockIds, withFieldDefaults } from "@/lib/conditions";
import { withCalculationAnswers } from "@/lib/calculations";
import { agreementMissingRequired } from "@/lib/types";
import { formatStockError, toStockItems, type StockAdjustResult } from "@/lib/stock";
import { formatMoney, generateOrderNumber, methodConfirmation, paymentMethodPublished, variantPublished, type Coupon, type BoothForm, type PaymentMethod, type Product, type Promotion, type ShippingOption, type Submission } from "@/lib/types";
import { normalizePaymentVerification, validatePaymentVerification } from "@/lib/payment-verification";
import { isValidFieldUploadPath } from "@/lib/file-upload";
import { addressFieldRequired, customerInfoConfig } from "@/lib/builder-model";

interface SubmitBody {
  slug?: string;
  buyer_name?: string;
  buyer_first_name?: string;
  buyer_last_name?: string;
  buyer_username?: string;
  buyer_display_name?: string;
  buyer_contact?: string;
  buyer_notes?: string | null;
  address?: Record<string, string> | null;
  answers?: Record<string, string | string[]>;
  items?: CartItemInput[];
  shipping_option_id?: string | null;
  coupon_code?: string | null; // legacy single code
  coupon_codes?: string[]; // P0-6: every code the buyer applied
  payment_proof_url?: string | null;
  payment_method_id?: string | null;
  payment_verification?: string | null;
  website?: string; // honeypot
}

function anonClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
}

export async function POST(req: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Server is not configured yet." }, { status: 503 });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: "Too many orders in a row. Wait a minute and try again." },
      { status: 429 },
    );
  }

  let body: SubmitBody;
  try {
    body = (await req.json()) as SubmitBody;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // Honeypot: real buyers never fill the hidden "website" field.
  if (body.website) return NextResponse.json({ ok: true });

  const slug = body.slug ?? "";
  const buyerName = (body.buyer_name ?? "").trim();
  const buyerContact = (body.buyer_contact ?? "").trim();
  if (!slug || !buyerName || !buyerContact) {
    return NextResponse.json({ error: "Name, contact, and form are required." }, { status: 400 });
  }
  // Split customer-info fields (parsed here; validated against the
  // Name & Email block's completeness config once the form is loaded,
  // below). Clients that send the split fields used to have to fill
  // them all; now only the fields the block SHOWS are required, so a
  // booth that hides the username never rejects an order over it.
  const buyerFirstName = (body.buyer_first_name ?? "").trim();
  const buyerLastName = (body.buyer_last_name ?? "").trim();
  const buyerUsername = (body.buyer_username ?? "").trim().replace(/^@+/, "");
  const items = (body.items ?? []).filter(
    (i) => i && typeof i.product_id === "string" && Number(i.quantity) > 0,
  );
  if (items.length === 0) {
    return NextResponse.json({ error: "Your order is empty." }, { status: 400 });
  }

  const reader = anonClient();
  const { data: form } = await reader
    .from("forms")
    .select("*")
    .eq("slug", slug)
    .eq("status", "published")
    .single();
  if (!form) {
    return NextResponse.json({ error: "This form is not open or does not exist." }, { status: 404 });
  }
  const typedForm = form as BoothForm;

  // Validate required field blocks and the address block.
  const answers = body.answers ?? {};
  // Conditional visibility (P0-8): the shared engine decides which
  // blocks are shown for THESE submitted answers. A hidden block is
  // skipped entirely: no required check, no consent check, and (via
  // effectiveAnswers below) its answer is not stored. This is the
  // authoritative half of the rule; the renderers run the same engine
  // so a buyer is never shown a field the server would reject them for.
  const visibleIds = visibleBlockIds(typedForm.blocks, answers);
  // Name & Email completeness (builder rebuild): the split identity
  // fields are required exactly when the block shows them and its
  // Required toggle is on. A booth with NO customer_info block keeps
  // the historical parity rule for clients that send the fields.
  const customerInfoBlock = typedForm.blocks.find((b) => b.type === "customer_info");
  if (customerInfoBlock && visibleIds.has(customerInfoBlock.id)) {
    const ciCfg = customerInfoConfig(customerInfoBlock);
    if (ciCfg.required) {
      if (ciCfg.showFullName && (!buyerFirstName || !buyerLastName)) {
        return NextResponse.json(
          { error: "First and last name are required." },
          { status: 400 },
        );
      }
      if (ciCfg.showUsername && !buyerUsername) {
        return NextResponse.json({ error: "Username is required." }, { status: 400 });
      }
    }
  } else if (
    !customerInfoBlock &&
    (body.buyer_first_name !== undefined || body.buyer_username !== undefined)
  ) {
    if (!buyerFirstName) {
      return NextResponse.json({ error: "First name is required." }, { status: 400 });
    }
    if (!buyerLastName) {
      return NextResponse.json({ error: "Last name is required." }, { status: 400 });
    }
    if (!buyerUsername) {
      return NextResponse.json({ error: "Username is required." }, { status: 400 });
    }
  }
  for (const block of typedForm.blocks) {
    if (!visibleIds.has(block.id)) continue;
    // Consent blocks: the client sends "yes" only when the box is checked.
    if (block.type === "confirmation") {
      if (answers[block.id] !== "yes") {
        return NextResponse.json(
          { error: `Please confirm: ${block.label?.trim() || "the required confirmation"}` },
          { status: 400 },
        );
      }
      continue;
    }
    // Agreement blocks (tranche 2): each item is its own consent,
    // recorded under its own answer key. Only items the builder
    // marked required gate submission (FIXES-ROUND-2 F4) - an
    // unmarked item is an optional opt-in and may stay unchecked.
    // The error names the missing required items themselves, not
    // just the block, and the renderers run the same helper so the
    // client never promises what the server would reject (or the
    // reverse).
    if (block.type === "agreement") {
      const missing = agreementMissingRequired(block, answers);
      if (missing.length > 0) {
        return NextResponse.json(
          {
            error: `Please review and agree: ${missing
              .map((it) => it.text.trim())
              .filter(Boolean)
              .join("; ")}`,
          },
          { status: 400 },
        );
      }
      continue;
    }
    if (!block.required) continue;
    if (block.type === "customer_info" || block.type === "products") continue;
    // Payment blocks are validated by the dedicated logic below (the proof
    // URL and method choice travel outside `answers`), so the generic
    // answers check must not reject them first.
    if (block.type === "payment_proof" || block.type === "payment_instructions") continue;
    // Hidden fields always carry their seller-set value (filled below
    // if a client somehow omitted it), and calculations are computed,
    // never answered: neither can be "missing" here.
    if (block.type === "hidden" || block.type === "calculation") continue;
    let v = answers[block.id];
    // A slider's resting start value is its value when untouched.
    if ((v == null || v === "") && block.type === "slider" && block.slider_start != null) {
      v = String(block.slider_start);
    }
    if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) {
      return NextResponse.json(
        { error: `"${block.label ?? block.type}" is required.` },
        { status: 400 },
      );
    }
  }
  // File Upload fields (P1-9): the answer is a storage path minted by
  // /api/upload-file for THIS form. Presence is enforced by the required
  // check above, the same way payment_proof_url is enforced; here a
  // non-empty value must be a well-formed reference under this form's
  // field-uploads prefix, so an order cannot carry an arbitrary string
  // or another form's file as its "upload".
  for (const block of typedForm.blocks) {
    if (block.type !== "file_upload" || !visibleIds.has(block.id)) continue;
    const v = answers[block.id];
    if (v == null || v === "") continue;
    if (!isValidFieldUploadPath(v, slug)) {
      return NextResponse.json(
        { error: `"${block.label ?? "File upload"}" has an invalid file. Please upload it again.` },
        { status: 400 },
      );
    }
  }
  const addressBlock = typedForm.blocks.find((b) => b.type === "address");
  if (addressBlock && visibleIds.has(addressBlock.id)) {
    const addr = body.address ?? {};
    // Required address fields follow the block's Address panel config
    // (builder rebuild); the renderers run the same helper.
    for (const key of ["name", "line1", "line2", "city", "state", "postal", "country"] as const) {
      if (
        addressFieldRequired(addressBlock, key) &&
        !String(addr[key] ?? "").trim()
      ) {
        return NextResponse.json(
          { error: "Please complete the shipping address." },
          { status: 400 },
        );
      }
    }
  }
  // Structured payment methods (item 1): when the payment block defines
  // methods, the buyer must pick a valid one, and the confirmation follows
  // the method (methodConfirmation): "hash" methods require their TXID
  // verification value and make the proof upload optional; "screenshot"
  // methods require the payment proof upload and make the verification
  // value optional. With no structured methods, the proof block's own
  // required flag rules, exactly as before.
  //
  // P0-7: unpublished methods are not offered, so an id that names one
  // is no method at all. "Request payment later" (settings) waives the
  // confirmation requirements entirely: the buyer may submit with no
  // proof and no TXID, and the order is recorded payment_due below.
  const proofBlock = typedForm.blocks.find((b) => b.type === "payment_proof");
  const paymentBlock = typedForm.blocks.find((b) => b.type === "payment_instructions");
  const paymentMethods: PaymentMethod[] = (paymentBlock?.methods ?? []).filter(
    paymentMethodPublished,
  );
  const payLater = Boolean(typedForm.settings?.request_payment_later);
  // Conditional visibility (P0-8): a hidden payment block asks for no
  // method, and a hidden proof block requires no upload. A proof block
  // that is absent entirely keeps the historical behavior (proofVisible
  // stays true), so only the present-but-hidden case changes anything.
  const paymentVisible = !paymentBlock || visibleIds.has(paymentBlock.id);
  const proofVisible = !proofBlock || visibleIds.has(proofBlock.id);
  let chosenMethod: PaymentMethod | null = null;
  let paymentVerification = (body.payment_verification ?? "").trim();
  if (paymentMethods.length > 0 && paymentVisible) {
    chosenMethod =
      paymentMethods.find((m) => m.id === body.payment_method_id) ?? null;
    if (!chosenMethod && paymentBlock?.required === false) {
      // Payment Info's Required toggle is off: ordering without
      // choosing a method is valid, and the confirmation checks below
      // (all keyed off a chosen method) skip themselves.
    } else if (!chosenMethod) {
      return NextResponse.json(
        { error: "Please choose a payment method." },
        { status: 400 },
      );
    }
    if (chosenMethod && !payLater) {
      if (methodConfirmation(chosenMethod) === "hash") {
        if (chosenMethod.verification_label?.trim() && !paymentVerification) {
          return NextResponse.json(
            { error: `${chosenMethod.verification_label.trim()} is required.` },
            { status: 400 },
          );
        }
      } else if (proofVisible && !body.payment_proof_url) {
        return NextResponse.json(
          { error: "Please upload your payment proof." },
          { status: 400 },
        );
      }
    }
    // Fix 1 (FIXES.md): a supplied TXID is format-checked for hash
    // methods (the panel's own payment address pasted into the field is
    // the classic failure) and stored in normalized form. This runs
    // even under request-payment-later: the waiver makes the TXID
    // optional, not exempt from a sanity check when one is supplied.
    if (chosenMethod && paymentVerification && methodConfirmation(chosenMethod) === "hash") {
      const verificationError = validatePaymentVerification(
        chosenMethod,
        paymentVerification,
      );
      if (verificationError) {
        return NextResponse.json({ error: verificationError }, { status: 400 });
      }
      paymentVerification = normalizePaymentVerification(
        chosenMethod,
        paymentVerification,
      );
    }
  } else if (
    !payLater &&
    proofBlock?.required &&
    visibleIds.has(proofBlock.id) &&
    !body.payment_proof_url
  ) {
    return NextResponse.json(
      { error: "Please upload your payment proof." },
      { status: 400 },
    );
  }
  // Payment is outstanding whenever nothing was collected with the
  // order: no proof upload and no TXID (FIXES-ROUND-2 F6). This used
  // to require the pay-later waiver, which stranded orders whose
  // checkout collected nothing for any other reason - a store-layout
  // booth with no payment methods configured, an optional proof the
  // buyer skipped - as "unpaid" forever: the buyer detail said
  // payment was still to be made but offered no Pay & Upload Proof
  // action, because that action (and the payment attach route) keys
  // off payment_due. A buyer who attached proof or a TXID paid, and
  // is never recorded due.
  const paymentDue = !body.payment_proof_url && !paymentVerification;

  // Load everything the pricing engine needs. Coupons and exact stock counts
  // need the service role (RLS hides them from anon); without it, coupon and
  // stock enforcement degrade gracefully and the order still goes through.
  const admin = getAdminSupabase();
  const dataClient = admin ?? reader;
  const [productsRes, shippingRes, promosRes] = await Promise.all([
    reader.from("products").select("*").eq("form_id", typedForm.id).eq("is_active", true),
    reader.from("shipping_options").select("*").eq("form_id", typedForm.id).eq("is_active", true),
    reader.from("promotions").select("*").eq("form_id", typedForm.id).eq("is_active", true),
  ]);
  const products = (productsRes.data ?? []) as Product[];
  const shippingOptions = (shippingRes.data ?? []) as ShippingOption[];
  const promotions = (promosRes.data ?? []) as Promotion[];

  const shippingOption = body.shipping_option_id
    ? (shippingOptions.find((s) => s.id === body.shipping_option_id) ?? null)
    : null;
  if (body.shipping_option_id && !shippingOption) {
    return NextResponse.json({ error: "That shipping option is no longer available." }, { status: 400 });
  }
  if (shippingOptions.length > 0 && !shippingOption) {
    return NextResponse.json({ error: "Please choose a shipping option." }, { status: 400 });
  }

  // Coupons (P0-6): the buyer may send several codes (coupon_codes;
  // coupon_code stays as the legacy single-code field). With the form's
  // multiple-codes toggle off, only the last code counts (the reference product:
  // "a new coupon replaces the current one"). Codes load through the
  // service role (RLS hides them from anon); without it, coupons are
  // skipped entirely, the existing graceful degradation.
  const allowMultipleCoupons = Boolean(typedForm.settings?.allow_multiple_coupons);
  const requestedCodes = normalizeCouponCodes(
    [...(body.coupon_codes ?? []), ...(body.coupon_code ? [body.coupon_code] : [])],
    allowMultipleCoupons,
  );
  if (allowMultipleCoupons && requestedCodes.length > MAX_COUPON_CODES) {
    return NextResponse.json(
      { error: `You can use up to ${MAX_COUPON_CODES} coupon codes per order.` },
      { status: 400 },
    );
  }
  let coupons: Coupon[] = [];
  if (requestedCodes.length > 0 && admin) {
    const { data } = await admin
      .from("coupons")
      .select("*")
      .eq("form_id", typedForm.id)
      .in("code", requestedCodes);
    const byCode = new Map(((data ?? []) as Coupon[]).map((c) => [c.code, c]));
    for (const code of requestedCodes) {
      const row = byCode.get(code);
      if (!row) {
        return NextResponse.json(
          {
            error:
              requestedCodes.length > 1
                ? `Coupon code ${code} is not valid.`
                : "That coupon code is not valid.",
          },
          { status: 400 },
        );
      }
      coupons.push(row);
    }
  }
  const couponHistory =
    coupons.length > 0 && admin
      ? await loadCouponHistory(admin, typedForm.id, buyerContact, coupons)
      : undefined;

  const priced = priceOrder({
    products,
    items,
    shippingOption,
    coupons,
    couponHistory,
    promotions,
    sale: typedForm.settings?.sale ?? null,
    paymentMethod: chosenMethod,
  });
  if (priced.coupon_error) {
    return NextResponse.json({ error: priced.coupon_error }, { status: 400 });
  }
  if (priced.payment_error) {
    return NextResponse.json({ error: priced.payment_error }, { status: 400 });
  }
  if (priced.lines.length === 0) {
    return NextResponse.json({ error: "Your order is empty." }, { status: 400 });
  }

  // MOQ from form settings: one booth model, so the minimum applies in
  // both product layouts (list and store) whenever it is set.
  const moq = typedForm.settings?.moq ?? 0;
  if (moq > 0 && priced.total_quantity < moq) {
    return NextResponse.json(
      { error: `This form needs a minimum order of ${moq} items. You have ${priced.total_quantity}.` },
      { status: 400 },
    );
  }

  // Variant availability + MAX/ORDER (P1-10). An item naming a variant
  // that exists but is unpublished is refused outright (priceOrder has
  // already dropped the line, which would otherwise silently shrink the
  // order), and the per-variant MAX/ORDER cap is enforced on the
  // aggregated quantity across duplicate items. A variant id naming
  // nothing keeps the historical base-price fallback and is skipped.
  {
    const variantTotals = new Map<string, number>();
    for (const item of items) {
      if (!item.variant_id) continue;
      const product = products.find((p) => p.id === item.product_id);
      const variant = product?.variants.find((v) => v.id === item.variant_id);
      if (!product || !variant) continue;
      if (!variantPublished(variant)) {
        return NextResponse.json(
          { error: `That option for ${product.name} is no longer available.` },
          { status: 400 },
        );
      }
      const key = `${item.product_id}:${item.variant_id}`;
      variantTotals.set(key, (variantTotals.get(key) ?? 0) + item.quantity);
    }
    for (const [key, qty] of variantTotals) {
      const [pid, vid] = key.split(":");
      const product = products.find((p) => p.id === pid)!;
      const variant = product.variants.find((v) => v.id === vid)!;
      if (variant.max_per_order != null && variant.max_per_order > 0 && qty > variant.max_per_order) {
        return NextResponse.json(
          {
            error: `You can order at most ${variant.max_per_order} × ${product.name} (${variant.name}) per order.`,
          },
          { status: 400 },
        );
      }
    }
  }

  // Per-variant stock pre-check. Variant stock lives in the product row's
  // variants JSON (already loaded above), so this needs no service role.
  // This is a friendly early error only: stock_quantity is now the
  // REMAINING count, and the authoritative, race-safe enforcement is the
  // guarded decrement in set_order_stock_state after the insert.
  for (const item of items) {
    if (!item.variant_id) continue;
    const product = products.find((p) => p.id === item.product_id);
    const variant = product?.variants.find((v) => v.id === item.variant_id);
    if (!product || !variant || variant.stock_quantity == null) continue;
    const requestedForVariant = items
      .filter((i) => i.product_id === item.product_id && i.variant_id === item.variant_id)
      .reduce((s, i) => s + i.quantity, 0);
    if (requestedForVariant > variant.stock_quantity) {
      return NextResponse.json(
        { error: `Only ${variant.stock_quantity} × ${product.name} (${variant.name}) available.` },
        { status: 400 },
      );
    }
  }

  // Product stock pre-check against the remaining counts on the loaded
  // product rows (stock is decremented per order now, so no order-history
  // sum is needed). Early error only; set_order_stock_state is the
  // race-safe enforcement after the insert.
  {
    const productMap = new Map(products.map((p) => [p.id, p]));
    const requested = new Map<string, number>();
    for (const line of priced.lines)
      requested.set(line.product_id, (requested.get(line.product_id) ?? 0) + line.quantity);
    for (const [pid, qty] of requested) {
      const product = productMap.get(pid);
      if (product?.stock_quantity != null && qty > product.stock_quantity) {
        return NextResponse.json(
          { error: `${product.name} does not have that many left.` },
          { status: 400 },
        );
      }
    }
  }

  // Unified account stamp (P1-12): when the buyer is signed in, the
  // order carries their account id, so My Purchases can claim it by
  // stamp as well as by the email rule (lib/purchases.ts). The session
  // rides the same-origin cookies the storefront already sends; a
  // guest checkout simply has none. Best-effort: any failure here
  // leaves a guest order, never a failed order.
  let buyerUserId: string | null = null;
  try {
    const serverClient = await getServerSupabase();
    if (serverClient) {
      const {
        data: { user },
      } = await serverClient.auth.getUser();
      buyerUserId = user?.id ?? null;
    }
  } catch {
    buyerUserId = null;
  }

  const storedAnswers = withFieldDefaults(
    typedForm.blocks,
    withCalculationAnswers(
      typedForm.blocks,
      withFieldDefaults(
        typedForm.blocks,
        effectiveAnswers(typedForm.blocks, answers),
      ),
    ),
  );
  // Display name (Name & Email completeness, builder rebuild): it has
  // no column of its own, so it rides the answers record under the
  // block's key. Set only when the block shows the field and the buyer
  // supplied a value; answerRows() iterates blocks, so the extra key
  // never renders as a stray row.
  const buyerDisplayName = (body.buyer_display_name ?? "").trim();
  if (
    buyerDisplayName &&
    customerInfoBlock &&
    customerInfoConfig(customerInfoBlock).showDisplayName
  ) {
    storedAnswers[`${customerInfoBlock.id}__display_name`] =
      buyerDisplayName.slice(0, 100);
  }

  const writer = admin ?? reader;
  const baseRow = {
    form_id: typedForm.id,
    // Only present when signed in: a guest insert never names the
    // column, so pre-migration projects keep the exact old row shape.
    ...(buyerUserId ? { user_id: buyerUserId } : {}),
    buyer_name: buyerName.slice(0, 200),
    buyer_first_name: buyerFirstName ? buyerFirstName.slice(0, 100) : null,
    buyer_last_name: buyerLastName ? buyerLastName.slice(0, 100) : null,
    buyer_username: buyerUsername ? buyerUsername.slice(0, 100) : null,
    buyer_contact: buyerContact.slice(0, 200),
    buyer_notes: body.buyer_notes?.slice(0, 2000) ?? null,
    address: body.address ?? null,
    // Hidden blocks' answers do not count (P0-8): they are not stored.
    // Tranche 2: calculation values are recomputed HERE from the pruned
    // answers (the stored figure is the server's own math, never the
    // client's claim), and seller defaults (price/date/time presets,
    // slider starts, hidden fixed values) are filled the same way the
    // renderers fill them.
    // F5: defaults are filled BEFORE the calculation pass as well as
    // after it, so a stored calculation is computed from the same
    // values the buyer saw live (a price preset or a slider's resting
    // value counts as its source value even when untouched). The
    // outer withFieldDefaults is unchanged behavior for every other
    // field; the inner one only feeds the calculation sources.
    answers: storedAnswers,
    shipping_option_id: shippingOption?.id ?? null,
    shipping_name: shippingOption?.name ?? null,
    payment_proof_url: body.payment_proof_url ?? null,
    payment_method: chosenMethod ? chosenMethod.label.slice(0, 200) : null,
    payment_verification: paymentVerification
      ? paymentVerification.slice(0, 500)
      : null,
    payment_adjustment_cents: priced.payment_adjustment_cents,
    payment_due: paymentDue,
    coupon_code: priced.coupon ? priced.coupon.code : null,
    coupon_codes: priced.coupons.map((c) => c.code),
    subtotal_cents: priced.subtotal_cents,
    discount_cents: priced.discount_cents,
    sale_name: priced.sale_name,
    sale_discount_cents: priced.sale_discount_cents,
    shipping_cents: priced.shipping_cents,
    total_cents: priced.total_cents,
    promo_summary: [...priced.promo_summary, ...priced.sale_summary].length
      ? [...priced.promo_summary, ...priced.sale_summary].join("; ")
      : null,
    status: "new",
  };
  // Order numbers are unique per form; retry a few times on the rare
  // collision (Postgres unique violation 23505). If the sale-breakdown,
  // coupons, or payments migration has not run yet, those columns do
  // not exist: strip them and retry so orders keep flowing (the totals
  // are unaffected; only the breakdown/code list is lost until the
  // migration runs).
  let submission: Submission | null = null;
  let insertError: unknown = null;
  let includeSale = true;
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = { ...baseRow, order_number: generateOrderNumber() };
    if (!includeSale) {
      delete (row as Record<string, unknown>).sale_name;
      delete (row as Record<string, unknown>).sale_discount_cents;
      delete (row as Record<string, unknown>).coupon_codes;
      delete (row as Record<string, unknown>).payment_adjustment_cents;
      delete (row as Record<string, unknown>).payment_due;
      // The buyer-accounts migration may be missing too (P1-12): the
      // order still places, it just goes unstamped until the migration
      // runs (the email-claim rule still finds it for the buyer).
      delete (row as Record<string, unknown>).user_id;
    }
    const res = await writer.from("submissions").insert(row).select("*").single();
    if (!res.error && res.data) {
      submission = res.data as Submission;
      insertError = null;
      break;
    }
    insertError = res.error;
    const code = (res.error as { code?: string } | null)?.code;
    if (includeSale && (code === "42703" || code === "PGRST204")) {
      includeSale = false;
      continue;
    }
    if (code !== "23505") break;
  }
  if (insertError || !submission) {
    console.error("submit: insert failed", insertError);
    return NextResponse.json({ error: "Could not place the order. Try again." }, { status: 500 });
  }
  const typedSubmission = submission;

  const { error: itemsError } = await writer.from("submission_items").insert(
    priced.lines.map((l) => ({ ...l, submission_id: typedSubmission.id })),
  );
  if (itemsError) console.error("submit: items insert failed", itemsError);

  // Count the coupon redemptions now that the order exists (P0-6),
  // BEFORE stock moves: the set_order_coupon_state RPC verifies every
  // limit under lock and flips submissions.coupons_applied in the same
  // transaction. If a limit failed in a race the pre-checks missed, the
  // just-created order is deleted and the order fails with the limit
  // error rather than overselling the coupon. Without a service-role
  // client, coupons stay validation-only, as before.
  let couponsCounted = false;
  if (priced.coupon_applications.length > 0 && admin) {
    const outcome = await applyOrderCoupons(
      admin,
      typedSubmission.id,
      priced.coupon_applications,
    );
    if (!outcome.ok) {
      await admin.from("submissions").delete().eq("id", typedSubmission.id);
      return NextResponse.json({ error: outcome.error }, { status: 400 });
    }
    couponsCounted = true;
  }

  // Decrement tracked stock now that the order exists (P0-3). The
  // set_order_stock_state RPC applies the guarded product/variant
  // decrements and flips submissions.stock_applied in one transaction.
  // If it reports insufficient stock (a race the pre-checks missed), the
  // just-created order is deleted and the order fails with the
  // availability error rather than overselling. The RPC is executable by
  // the service role only, so without an admin client stock stays
  // validation-only, as it was before this feature.
  if (admin) {
    const { data: stockData, error: stockError } = await admin.rpc(
      "set_order_stock_state",
      {
        p_submission_id: typedSubmission.id,
        p_items: toStockItems(priced.lines),
        p_applied: true,
      },
    );
    const stockResult = stockData as StockAdjustResult | null;
    if (!stockError && stockResult && !stockResult.ok && stockResult.failure) {
      // The order is being deleted: give its coupon redemptions back
      // first so the counters do not leak for an order that never was.
      if (couponsCounted) {
        const { data: relData, error: relError } = await admin.rpc(
          "set_order_coupon_state",
          {
            p_submission_id: typedSubmission.id,
            p_redemptions: [],
            p_applied: false,
          },
        );
        const relResult = relData as CouponAdjustResult | null;
        if (relError || !relResult?.ok) {
          console.error(
            "submit: coupon release after stock failure failed",
            relError ?? relResult,
          );
        }
      }
      await admin.from("submissions").delete().eq("id", typedSubmission.id);
      return NextResponse.json(
        { error: formatStockError(stockResult.failure) },
        { status: 400 },
      );
    }
    if (stockError || !stockResult?.ok) {
      // Infrastructure failure (e.g. the stock migration has not run yet):
      // keep the order and log. stock_applied stays false, so a later
      // cancel will not restore stock that was never taken.
      console.error("submit: stock decrement failed", stockError ?? stockResult);
    }
  }

  // Saved buyer info, fill-if-empty (P1-12): after a signed-in
  // checkout, what the buyer just entered becomes their saved checkout
  // info ONLY when the saved record is completely empty. A non-empty
  // record is never auto-touched - checkout edits are per-order unless
  // the buyer saves them in Settings themselves. Pre-migration the
  // column read errors and this whole step quietly skips.
  if (buyerUserId && admin) {
    try {
      const { data: profile, error: profileError } = await admin
        .from("profiles")
        .select("saved_buyer_info")
        .eq("id", buyerUserId)
        .single();
      if (
        !profileError &&
        profile &&
        savedInfoIsEmpty(parseSavedBuyerInfo(profile.saved_buyer_info))
      ) {
        const entered = savedInfoFromCheckout({
          buyerName,
          buyerContact,
          address: body.address ?? null,
        });
        if (!savedInfoIsEmpty(entered)) {
          await admin
            .from("profiles")
            .update({ saved_buyer_info: entered })
            .eq("id", buyerUserId);
        }
      }
    } catch {
      // Best-effort like the notifications below; never fails the order.
    }
  }

  // Seller profile for notification routing (email + own Telegram chat).
  let sellerEmail: string | null = null;
  let sellerTelegram: string | null = null;
  if (admin) {
    const { data: profile } = await admin
      .from("profiles")
      .select("email, telegram_chat_id")
      .eq("id", typedForm.owner_id)
      .single();
    sellerEmail = (profile?.email as string) ?? null;
    sellerTelegram = (profile?.telegram_chat_id as string) ?? null;
  }

  const sellerNotify =
    typedForm.settings?.seller_email_notify !== false || Boolean(sellerTelegram);
  const buyerEmailOn = typedForm.settings?.buyer_confirmation_email !== false;
  if (sellerNotify || buyerEmailOn) {
    await notifyNewSubmission({
      formTitle: typedForm.title,
      formSlug: typedForm.slug,
      submission: typedSubmission,
      itemLines: priced.lines.map(
        (l) =>
          `${l.quantity} x ${l.product_name}${l.variant_name ? ` (${l.variant_name})` : ""}: ${formatMoney(l.line_total_cents)}`,
      ),
      paymentMethod: chosenMethod,
      sellerEmail,
      sellerTelegramChatId: sellerTelegram,
      sellerNotify,
      buyerConfirmationEmail: buyerEmailOn,
    });
  }

  return NextResponse.json({
    ok: true,
    order_id: typedSubmission.id,
    order_number: typedSubmission.order_number ?? null,
    total_cents: priced.total_cents,
  });
}
