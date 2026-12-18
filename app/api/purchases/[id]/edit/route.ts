import { NextResponse } from "next/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { applyOrderEdit, type OrderEditInput } from "@/lib/order-edit-server";
import { parseOrderAdjustments } from "@/lib/order-edit";
import { buyerCanEditOrder } from "@/lib/purchases";
import { loadClaimedPurchase } from "@/lib/purchases-server";

/**
 * Edit Your Order (P1-12). The buyer-side twin of /api/orders/edit:
 * same executor (applyOrderEdit), same re-pricing, stock replacement
 * and coupon reconciliation. What differs is the trust path - the
 * buyer has no RLS access to the order, so this route authenticates
 * the session, loads the order through the service role, and enforces
 * the claim rule (lib/purchases.ts) plus the buyer-only gate (editing
 * closes once the order leaves "Received") before the executor runs.
 *
 * Buyers edit a narrower surface than sellers: line-item quantities
 * and removals (never additions - they can only change what they
 * ordered), their own name/contact, the shipping address, and the
 * shipping option. Any seller discount or seller-applied coupon
 * already on the order is preserved verbatim by re-supplying the
 * recorded adjustments as the edit input; seller notes are never in
 * the buyer's reach.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }
  const supabase = await getServerSupabase();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const admin = getAdminSupabase();
  if (!admin) {
    return NextResponse.json(
      { error: "Order editing is unavailable right now." },
      { status: 503 },
    );
  }

  const { id } = await params;
  const account = { id: user.id, email: user.email ?? null };
  const claimed = await loadClaimedPurchase(admin, account, id);
  if (!claimed) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  const { submission } = claimed;
  // Settings > Order Edits (builder rebuild): the booth can turn
  // buyer editing off entirely.
  if (claimed.form.settings?.buyer_edits === false) {
    return NextResponse.json(
      { error: "The seller has turned off order editing for this booth." },
      { status: 403 },
    );
  }
  if (!buyerCanEditOrder(submission)) {
    return NextResponse.json(
      {
        error:
          "This order can no longer be edited: the seller has started working on it. Contact the seller to make a change.",
      },
      { status: 400 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  // The executor's line contract: quantity >= 1 per line, and a line
  // the buyer removed is simply absent (quantity 0 rows are dropped
  // here). Additions are refused: a buyer line must already be on the
  // order, so a crafted request cannot add products the buyer never
  // ordered (the executor would price them as new lines).
  const currentKeys = new Set(
    (submission.items ?? [])
      .filter((i) => i.product_id)
      .map((i) => `${i.product_id}::${i.variant_id ?? ""}`),
  );
  const items = Array.isArray(body.items)
    ? body.items
        .filter(
          (i): i is Record<string, unknown> =>
            Boolean(i) && typeof i === "object",
        )
        .map((i) => ({
          product_id: typeof i.product_id === "string" ? i.product_id : "",
          variant_id:
            typeof i.variant_id === "string" ? i.variant_id : null,
          quantity:
            typeof i.quantity === "number" && Number.isFinite(i.quantity)
              ? Math.floor(i.quantity)
              : 0,
        }))
        .filter(
          (i) =>
            i.product_id &&
            i.quantity >= 1 &&
            currentKeys.has(`${i.product_id}::${i.variant_id ?? ""}`),
        )
    : [];

  // Preserve the seller's own adjustments exactly as recorded; the
  // buyer can neither see nor change them, and the executor's diff
  // then reports no seller-side change.
  const preserved = parseOrderAdjustments(submission.adjustments);
  const input: OrderEditInput = {
    items,
    buyer_name: typeof body.buyer_name === "string" ? body.buyer_name : "",
    buyer_first_name: submission.buyer_first_name,
    buyer_last_name: submission.buyer_last_name,
    buyer_username: submission.buyer_username,
    buyer_contact:
      typeof body.buyer_contact === "string" ? body.buyer_contact : "",
    buyer_notes: submission.buyer_notes,
    address:
      body.address &&
      typeof body.address === "object" &&
      !Array.isArray(body.address) &&
      Object.values(body.address as Record<string, unknown>).some(
        (v) => typeof v === "string" && v.trim(),
      )
        ? (body.address as Record<string, string>)
        : null,
    shipping_option_id:
      typeof body.shipping_option_id === "string"
        ? body.shipping_option_id
        : null,
    keep_coupon_codes: (submission.coupon_codes ?? []).filter(Boolean),
    seller_discount: preserved.seller_discount
      ? {
          kind: preserved.seller_discount.kind,
          value: preserved.seller_discount.value,
        }
      : null,
    seller_coupon_code: preserved.seller_coupon?.code ?? null,
    seller_notes: undefined, // never the buyer's to touch
    notify_buyer: false, // buyer edits notify the SELLER (in the executor)
  };

  const outcome = await applyOrderEdit(
    admin,
    submission,
    { id: user.id, email: user.email ?? null, kind: "buyer" },
    input,
  );
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.error }, { status: 400 });
  }
  return NextResponse.json({
    ok: true,
    changed: outcome.changed,
    total_cents: outcome.total_cents,
  });
}
