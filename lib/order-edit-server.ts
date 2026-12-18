import type { SupabaseClient } from "@supabase/supabase-js";
import { priceOrder, type CartItemInput } from "./pricing";
import { getAdminSupabase } from "./supabase/server";
import { loadCouponHistory, reconcileOrderCoupons } from "./coupons-server";
import { runStockReplacement } from "./stock-server";
import { looksLikeEmail, notifyBuyerEdit, notifyOrderEdited } from "./notify";
import {
  backOutOwnHistory,
  backOutOwnRedemption,
  buildEditEntry,
  bypassCouponLimits,
  computeSellerDiscountCents,
  diffOrderEdit,
  diffSidesFromSubmission,
  parseEditHistory,
  parseOrderAdjustments,
  type EditDiffSides,
} from "./order-edit";
import { toStockItems } from "./stock";
import {
  formatMoney,
  variantPublished,
  type Coupon,
  type BoothForm,
  type OrderAdjustments,
  type OrderEditChange,
  type PaymentMethod,
  type Product,
  type Promotion,
  type ShippingOption,
  type Submission,
  type SubmissionItem,
} from "./types";

/**
 * Edit Order executor (P1-11; buyer edits P1-12). One server-side path
 * for order edits from either side of the counter, modelled on
 * changeOrderStatus (lib/order-status.ts): the seller caller
 * (app/api/orders/edit) authenticates and loads the submission through
 * the RLS client, so owner/collaborator access is enforced by the same
 * policies as every other order operation; the buyer caller
 * (app/api/purchases/[id]/edit) authenticates the buyer, enforces the
 * claim rule + still-Received gate itself, and passes the service-role
 * admin client. Stock and coupon transitions run through the
 * service-role admin client either way.
 *
 * The save pipeline, in order:
 *   1. Validate + re-price the whole order through priceOrder (the
 *      single pricing engine). The client never sets totals.
 *   2. Diff old vs new; a save that changes nothing writes nothing.
 *   3. Stock replacement (exactly-once; see runStockReplacement).
 *   4. Coupon reconciliation (see reconcileOrderCoupons).
 *   5. The submissions row + line items are rewritten from the
 *      re-pricing, with the adjustments record and an appended
 *      edit-history entry. A failure after a transition compensates
 *      the transitions best-effort before returning the error.
 *   6. The buyer email goes out only when the seller asked for it.
 *
 * Spec status: the reference product's edit-order behaviour is help-doc [V] only
 * (unverifiable live: their account had no orders). Choices made where
 * the docs are silent are marked UNVERIFIED.
 */

export interface OrderEditInput {
  items: { product_id: string; variant_id?: string | null; quantity: number }[];
  buyer_name: string;
  buyer_first_name?: string | null;
  buyer_last_name?: string | null;
  buyer_username?: string | null;
  buyer_contact: string;
  buyer_notes?: string | null;
  address?: Record<string, string> | null;
  shipping_option_id?: string | null;
  /** Present only when the seller actually edited the notes field. */
  seller_notes?: string;
  /** Recorded buyer coupon codes the seller kept on the order. */
  keep_coupon_codes: string[];
  seller_discount: { kind: "percent" | "fixed"; value: number } | null;
  seller_coupon_code: string | null;
  notify_buyer: boolean;
}

export type OrderEditOutcome =
  | { ok: true; changed: boolean; total_cents: number }
  | { ok: false; error: string };

const err = (error: string): OrderEditOutcome => ({ ok: false, error });

export async function applyOrderEdit(
  supabase: SupabaseClient,
  submission: Submission,
  actor: { id: string; email: string | null; kind?: "seller" | "buyer" },
  input: OrderEditInput,
): Promise<OrderEditOutcome> {
  // P1-12: the same executor serves the buyer's Edit Your Order (the
  // /api/purchases route authenticates the buyer, verifies the claim
  // rule and the still-Received gate, preserves any seller adjustments
  // in the input, and passes the ADMIN client as `supabase`, since the
  // buyer's RLS session cannot read the order). Two things differ by
  // actor: the history entry records actor_kind, and the notification
  // flips - a seller edit emails the BUYER only when the seller opted
  // in (input.notify_buyer); a buyer edit ALWAYS emails the SELLER,
  // because the seller has to fulfil the changed order.
  const actorKind = actor.kind ?? "seller";
  const admin = getAdminSupabase();
  const dataClient = admin ?? supabase;

  const { data: formRow } = await supabase
    .from("forms")
    .select("*")
    .eq("id", submission.form_id)
    .single();
  if (!formRow) return err("This order's form could not be loaded.");
  const form = formRow as BoothForm;

  // submission_items has no created_at column: ordering by it fails
  // the read and leaves currentItems empty (FIXES-ROUND-2 F1). The
  // seller pages' embedded join specifies no order; match it.
  const { data: itemRows } = await supabase
    .from("submission_items")
    .select("*")
    .eq("submission_id", submission.id);
  const currentItems = (itemRows ?? []) as SubmissionItem[];

  const [productsRes, shippingRes, promosRes, couponsRes] = await Promise.all([
    supabase.from("products").select("*").eq("form_id", form.id),
    supabase.from("shipping_options").select("*").eq("form_id", form.id),
    supabase
      .from("promotions")
      .select("*")
      .eq("form_id", form.id)
      .eq("is_active", true),
    dataClient.from("coupons").select("*").eq("form_id", form.id),
  ]);
  const allProducts = (productsRes.data ?? []) as Product[];
  const allShipping = (shippingRes.data ?? []) as ShippingOption[];
  const promotions = (promosRes.data ?? []) as Promotion[];
  const allCoupons = (couponsRes.data ?? []) as Coupon[];

  // ---------------------------------------------------------- items
  const cartItems: CartItemInput[] = [];
  for (const raw of input.items) {
    const quantity = Number(raw.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return err(
        "Quantities must be whole numbers of at least 1. Remove a line to take it off the order.",
      );
    }
    cartItems.push({
      product_id: raw.product_id,
      variant_id: raw.variant_id ?? null,
      quantity,
    });
  }
  if (cartItems.length === 0) return err("An order needs at least one item.");

  const currentProductIds = new Set(
    currentItems.map((i) => i.product_id).filter(Boolean),
  );
  for (const item of cartItems) {
    const product = allProducts.find((p) => p.id === item.product_id);
    if (!product) return err("That product is no longer on this form.");
    const isNewLine = !currentItems.some(
      (i) =>
        i.product_id === item.product_id &&
        (i.variant_id ?? null) === (item.variant_id ?? null),
    );
    if (isNewLine && !product.is_active) {
      return err(`${product.name} is no longer available to add.`);
    }
    if (item.variant_id) {
      const variant = product.variants.find((v) => v.id === item.variant_id);
      if (!variant) {
        return err(`That option for ${product.name} no longer exists.`);
      }
      if (!variantPublished(variant)) {
        return err(`That option for ${product.name} is no longer available.`);
      }
    }
  }
  // Per-variant MAX/ORDER, aggregated across duplicate lines (mirrors
  // the submit route's P1-10 enforcement).
  {
    const variantTotals = new Map<string, number>();
    for (const item of cartItems) {
      if (!item.variant_id) continue;
      const key = `${item.product_id}:${item.variant_id}`;
      variantTotals.set(key, (variantTotals.get(key) ?? 0) + item.quantity);
    }
    for (const [key, qty] of variantTotals) {
      const [pid, vid] = key.split(":");
      const product = allProducts.find((p) => p.id === pid)!;
      const variant = product.variants.find((v) => v.id === vid)!;
      if (
        variant.max_per_order != null &&
        variant.max_per_order > 0 &&
        qty > variant.max_per_order
      ) {
        return err(
          `You can order at most ${variant.max_per_order} × ${product.name} (${variant.name}) per order.`,
        );
      }
    }
  }
  // The engine only prices products it is given: active products, plus
  // any inactive product this order already holds a line for (an
  // existing line keeps pricing at its catalog price; it just cannot
  // be newly added, enforced above). Form MOQ is NOT enforced on
  // edits (UNVERIFIED): the minimum governs placing an order, and a
  // seller correcting an order must be able to shrink it.
  const pricingProducts = allProducts.filter(
    (p) => p.is_active || currentProductIds.has(p.id),
  );

  // ---------------------------------------------------------- shipping
  let shippingOption: ShippingOption | null = null;
  if (input.shipping_option_id) {
    shippingOption =
      allShipping.find((s) => s.id === input.shipping_option_id) ?? null;
    if (
      !shippingOption ||
      (!shippingOption.is_active &&
        shippingOption.id !== submission.shipping_option_id)
    ) {
      return err("That shipping option is no longer available.");
    }
  }

  // ---------------------------------------------------------- coupons
  const recordedCodes =
    submission.coupon_codes && submission.coupon_codes.length
      ? [...submission.coupon_codes]
      : submission.coupon_code
        ? [submission.coupon_code]
        : [];
  const keepSet = new Set(input.keep_coupon_codes);
  const keptCodes = recordedCodes.filter((c) => keepSet.has(c));
  const buyerCouponRows: Coupon[] = [];
  for (const code of keptCodes) {
    const row = allCoupons.find((c) => c.code === code);
    if (!row) {
      return err(
        `Coupon ${code} no longer exists. Remove it from the order to save.`,
      );
    }
    buyerCouponRows.push(row);
  }

  let sellerCouponRow: Coupon | null = null;
  if (input.seller_coupon_code) {
    const code = input.seller_coupon_code.trim();
    sellerCouponRow = allCoupons.find((c) => c.code === code) ?? null;
    if (!sellerCouponRow) return err("That coupon code is not valid.");
    if (keptCodes.includes(sellerCouponRow.code)) {
      return err("That coupon is already on this order as a buyer coupon.");
    }
  }

  // This order's own counted redemptions, so re-pricing can back them
  // out of the limit checks (the engine must judge the edited order as
  // a fresh placement; the authoritative re-check happens under lock
  // when the reconciliation applies the new set).
  const ownDiscountByCouponId = new Map<string, number>();
  const recordedDiscountByCouponId = new Map<string, number>();
  const ownUsesByCouponId: Record<string, number> = {};
  if (admin) {
    const { data: redemptionRows } = await admin
      .from("coupon_redemptions")
      .select("coupon_id, discount_cents, released")
      .eq("submission_id", submission.id);
    for (const r of redemptionRows ?? []) {
      // Every recorded row, for the write-failure compensation below.
      recordedDiscountByCouponId.set(
        r.coupon_id as string,
        (recordedDiscountByCouponId.get(r.coupon_id as string) ?? 0) +
          (r.discount_cents as number),
      );
      if (r.released) continue;
      ownDiscountByCouponId.set(
        r.coupon_id as string,
        (ownDiscountByCouponId.get(r.coupon_id as string) ?? 0) +
          (r.discount_cents as number),
      );
      ownUsesByCouponId[r.coupon_id as string] =
        (ownUsesByCouponId[r.coupon_id as string] ?? 0) + 1;
    }
    if (
      Object.keys(ownUsesByCouponId).length === 0 &&
      submission.coupons_applied &&
      submission.coupon_code
    ) {
      // Legacy order: counted with only the code recorded.
      const legacy = allCoupons.find((c) => c.code === submission.coupon_code);
      if (legacy) ownUsesByCouponId[legacy.id] = 1;
    }
  }

  const buyerSnapshots = buyerCouponRows.map((c) => {
    const own = ownDiscountByCouponId.get(c.id);
    return own != null ? backOutOwnRedemption(c, own) : c;
  });
  const pricingCoupons = [
    ...buyerSnapshots,
    ...(sellerCouponRow ? [bypassCouponLimits(sellerCouponRow)] : []),
  ];

  let couponHistory;
  if (admin && pricingCoupons.length > 0) {
    const loaded = await loadCouponHistory(
      admin,
      form.id,
      submission.buyer_contact,
      pricingCoupons,
    );
    couponHistory = backOutOwnHistory(loaded, {
      orderCountsAsPrior: submission.status !== "cancelled",
      ownUsesByCouponId,
    });
  }

  // The order's payment method (label match, as stored at submit) so
  // its adjustment re-prices with the edit. A method the seller has
  // since removed from the form prices as no method: no adjustment.
  const paymentBlock = form.blocks.find((b) => b.type === "payment_instructions");
  const paymentMethod: PaymentMethod | null =
    paymentBlock?.methods?.find((m) => m.label === submission.payment_method) ??
    null;

  // ---------------------------------------------------------- pricing
  const priced = priceOrder({
    products: pricingProducts,
    items: cartItems,
    shippingOption,
    coupons: pricingCoupons,
    couponHistory,
    promotions,
    sale: form.settings?.sale ?? null,
    paymentMethod,
  });
  if (priced.coupon_error) return err(priced.coupon_error);
  if (priced.payment_error) return err(priced.payment_error);
  if (priced.lines.length === 0) return err("An order needs at least one item.");

  const buyerApplications = priced.coupon_applications.filter(
    (a) => a.coupon.id !== sellerCouponRow?.id,
  );
  const sellerApplication = sellerCouponRow
    ? priced.coupon_applications.find((a) => a.coupon.id === sellerCouponRow.id)
    : undefined;
  if (sellerCouponRow && !sellerApplication) {
    return err("That coupon does not apply to this order.");
  }

  const sellerDiscountCents = computeSellerDiscountCents(
    input.seller_discount,
    priced,
  );
  const newAdjustments: OrderAdjustments = {
    seller_discount: input.seller_discount
      ? { ...input.seller_discount, discount_cents: sellerDiscountCents }
      : null,
    seller_coupon: sellerCouponRow
      ? {
          coupon_id: sellerCouponRow.id,
          code: sellerCouponRow.code,
          discount_cents: sellerApplication?.discount_cents ?? 0,
        }
      : null,
  };
  const finalTotalCents = priced.total_cents - sellerDiscountCents;
  const finalDiscountCents = priced.discount_cents + sellerDiscountCents;
  const buyerAppliedCodes = buyerApplications.map((a) => a.coupon.code);

  // ---------------------------------------------------------- the diff
  const buyerName = input.buyer_name.trim().slice(0, 200);
  const buyerContact = input.buyer_contact.trim().slice(0, 200);
  if (!buyerName || !buyerContact) {
    return err("The buyer name and contact are required.");
  }
  const cleanText = (v: string | null | undefined, max: number) => {
    const t = (v ?? "").trim();
    return t ? t.slice(0, max) : null;
  };
  const address =
    input.address === undefined
      ? submission.address
      : input.address === null
        ? null
        : Object.fromEntries(
            Object.entries(input.address).map(([k, v]) => [
              k,
              String(v ?? "").slice(0, 200),
            ]),
          );

  const afterSides: EditDiffSides = {
    items: priced.lines.map((l) => ({
      product_id: l.product_id,
      variant_id: l.variant_id,
      product_name: l.product_name,
      variant_name: l.variant_name,
      quantity: l.quantity,
    })),
    buyer_name: buyerName,
    buyer_first_name: cleanText(input.buyer_first_name, 100),
    buyer_last_name: cleanText(input.buyer_last_name, 100),
    buyer_username: cleanText(
      input.buyer_username?.replace(/^@+/, ""),
      100,
    ),
    buyer_contact: buyerContact,
    buyer_notes:
      input.buyer_notes === undefined
        ? submission.buyer_notes
        : cleanText(input.buyer_notes, 2000),
    address,
    shipping_name: shippingOption?.name ?? null,
    coupon_codes: keptCodes,
    seller_discount: input.seller_discount,
    seller_coupon_code: sellerCouponRow?.code ?? null,
  };
  const changes = diffOrderEdit(
    diffSidesFromSubmission(submission, currentItems),
    afterSides,
  );
  if (changes.length === 0 && finalTotalCents !== submission.total_cents) {
    // No field changed, but the catalog moved since the order was
    // placed: the re-priced totals are still a real change to record.
    changes.push({
      field: "totals",
      label: "Totals recalculated at current prices",
      from: formatMoney(submission.total_cents),
      to: formatMoney(finalTotalCents),
    });
  }
  const sellerNotesChanged =
    input.seller_notes !== undefined &&
    input.seller_notes !== (submission.seller_notes ?? "");
  const priorAdjustments = parseOrderAdjustments(submission.adjustments);
  const adjustmentsChanged =
    JSON.stringify(priorAdjustments) !== JSON.stringify(newAdjustments);
  if (changes.length === 0 && !sellerNotesChanged && !adjustmentsChanged) {
    return { ok: true, changed: false, total_cents: submission.total_cents };
  }
  const itemsChanged = changes.some((c) => c.field === "items");

  const willNotify = Boolean(
    actorKind === "seller" &&
      input.notify_buyer &&
      changes.length > 0 &&
      looksLikeEmail(buyerContact),
  );
  const willNotifySeller = actorKind === "buyer" && changes.length > 0;
  const historyChanges: OrderEditChange[] = sellerNotesChanged
    ? [
        ...changes,
        { field: "seller_notes", label: "Seller notes updated", from: null, to: null },
      ]
    : changes;
  const entry = buildEditEntry({
    actor: actor.id,
    actorEmail: actor.email,
    actorKind,
    changes: historyChanges,
    totalBeforeCents: submission.total_cents,
    totalAfterCents: finalTotalCents,
    buyerNotified: willNotify,
    sellerNotified: willNotifySeller,
  });
  const newHistory = [...parseEditHistory(submission.edit_history), entry];

  // ---------------------------------------------------------- transitions
  let stockMoved = false;
  if (admin && itemsChanged && submission.stock_applied) {
    const outcome = await runStockReplacement(
      admin,
      submission,
      toStockItems(priced.lines),
    );
    if (!outcome.ok) return err(outcome.error);
    stockMoved = outcome.ran;
  }

  let couponsMoved = false;
  if (admin) {
    const outcome = await reconcileOrderCoupons(admin, submission, {
      newApplications: buyerApplications.map((a) => ({
        coupon_id: a.coupon.id,
        discount_cents: a.discount_cents,
      })),
      cartChanged: itemsChanged,
      coupons: allCoupons,
    });
    if (!outcome.ok) {
      // Compensate the stock move so the failed edit leaves the
      // order's stock position exactly as it was.
      if (stockMoved) {
        const undo = await runStockReplacement(
          admin,
          submission,
          toStockItems(currentItems),
        );
        if (!undo.ok) {
          console.error(
            "order-edit: stock compensation failed for order",
            submission.id,
          );
        }
      }
      return err(outcome.error);
    }
    couponsMoved = outcome.ran;
  }

  // ---------------------------------------------------------- the write
  const updateRow: Record<string, unknown> = {
    buyer_name: buyerName,
    buyer_first_name: afterSides.buyer_first_name,
    buyer_last_name: afterSides.buyer_last_name,
    buyer_username: afterSides.buyer_username,
    buyer_contact: buyerContact,
    buyer_notes: afterSides.buyer_notes,
    address,
    shipping_option_id: shippingOption?.id ?? null,
    shipping_name: shippingOption?.name ?? null,
    coupon_code: buyerAppliedCodes[0] ?? null,
    coupon_codes: buyerAppliedCodes,
    subtotal_cents: priced.subtotal_cents,
    discount_cents: finalDiscountCents,
    sale_name: priced.sale_name,
    sale_discount_cents: priced.sale_discount_cents,
    shipping_cents: priced.shipping_cents,
    total_cents: finalTotalCents,
    promo_summary: [...priced.promo_summary, ...priced.sale_summary].length
      ? [...priced.promo_summary, ...priced.sale_summary].join("; ")
      : null,
    payment_adjustment_cents: priced.payment_adjustment_cents,
    adjustments: newAdjustments,
    edit_history: newHistory,
  };
  if (input.seller_notes !== undefined) {
    updateRow.seller_notes = input.seller_notes.trim()
      ? input.seller_notes.slice(0, 2000)
      : null;
  }

  let writeError = (
    await supabase
      .from("submissions")
      .update(updateRow)
      .eq("id", submission.id)
      .select("id")
      .single()
  ).error;
  if (writeError) {
    const code = (writeError as { code?: string }).code;
    if (code === "42703" || code === "PGRST204") {
      // The order-edits migration has not run yet: the edit itself
      // still saves; only the adjustments record and history wait for
      // the migration (the totals and breakdowns are unaffected).
      const stripped = { ...updateRow };
      delete stripped.adjustments;
      delete stripped.edit_history;
      console.error(
        "order-edit: adjustments columns missing (migration not run); saving without them",
      );
      writeError = (
        await supabase
          .from("submissions")
          .update(stripped)
          .eq("id", submission.id)
          .select("id")
          .single()
      ).error;
    }
  }
  if (writeError) {
    console.error("order-edit: submission update failed", writeError);
    // Best-effort compensation: put stock and coupon state back.
    if (admin && stockMoved) {
      const undo = await runStockReplacement(
        admin,
        submission,
        toStockItems(currentItems),
      );
      if (!undo.ok) {
        console.error("order-edit: stock compensation failed", submission.id);
      }
    }
    if (admin && couponsMoved) {
      const countedBefore = [...recordedDiscountByCouponId.entries()].map(
        ([coupon_id, discount_cents]) => ({ coupon_id, discount_cents }),
      );
      const undo = await reconcileOrderCoupons(admin, submission, {
        newApplications: countedBefore,
        cartChanged: true,
        coupons: allCoupons,
      });
      if (!undo.ok) {
        console.error("order-edit: coupon compensation failed", submission.id);
      }
    }
    return err("Could not save the edit. Try again.");
  }

  // Line items are replaced wholesale from the re-pricing (mirrors the
  // submit route: an items failure is logged, the order row stands).
  const { error: deleteError } = await dataClient
    .from("submission_items")
    .delete()
    .eq("submission_id", submission.id);
  if (deleteError) {
    console.error("order-edit: item delete failed", deleteError);
  } else if (priced.lines.length > 0) {
    const { error: insertError } = await dataClient
      .from("submission_items")
      .insert(
        priced.lines.map((l) => ({
          submission_id: submission.id,
          product_id: l.product_id,
          product_name: l.product_name,
          variant_id: l.variant_id,
          variant_name: l.variant_name,
          unit_price_cents: l.unit_price_cents,
          quantity: l.quantity,
          line_total_cents: l.line_total_cents,
        })),
      );
    if (insertError) console.error("order-edit: item insert failed", insertError);
  }

  // ---------------------------------------------------------- buyer email
  const editedSubmission: Submission = {
    ...submission,
    buyer_name: buyerName,
    buyer_contact: buyerContact,
    total_cents: finalTotalCents,
  };
  const editedItemLines = priced.lines.map(
    (l) =>
      `${l.quantity} x ${l.product_name}${l.variant_name ? ` (${l.variant_name})` : ""}: ${formatMoney(l.line_total_cents)}`,
  );
  if (willNotify) {
    await notifyOrderEdited({
      formTitle: form.title,
      submission: editedSubmission,
      changes,
      itemLines: editedItemLines,
    });
  }

  // ---------------------------------------------------------- seller email
  // Buyer edits only (P1-12): always sent, to the form owner's profile
  // email with the NOTIFY_EMAIL_TO fallback inside notifyBuyerEdit.
  if (willNotifySeller) {
    let sellerEmail: string | null = null;
    if (admin) {
      const { data: profile } = await admin
        .from("profiles")
        .select("email")
        .eq("id", form.owner_id)
        .single();
      sellerEmail = (profile?.email as string) ?? null;
    }
    await notifyBuyerEdit({
      formTitle: form.title,
      submission: editedSubmission,
      changes,
      itemLines: editedItemLines,
      sellerEmail,
    });
  }

  return { ok: true, changed: true, total_cents: finalTotalCents };
}
