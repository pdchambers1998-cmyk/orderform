import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { priceOrder } from "@/lib/pricing";
import {
  MAX_COUPON_CODES,
  describeCoupon,
  normalizeCouponCodes,
} from "@/lib/coupons";
import { loadCouponHistory } from "@/lib/coupons-server";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import type {
  Coupon,
  FormSettings,
  Product,
  Promotion,
  ShippingOption,
} from "@/lib/types";

// POST /api/coupon { slug, code?, codes?, items, shipping_option_id?,
// buyer_contact? } - live coupon check for buyers (P0-6). Validates a
// whole SET of codes at once (the already-applied ones plus the new
// one) and returns each code's discount on the current cart, so the
// buyer UI can render the applied chips from server truth. Codes are
// never listed publicly; this only answers for codes the buyer typed.
// buyer_contact is optional: with it, the per-customer and
// first-order limits are checked too; without it they are enforced at
// submit time instead.
export async function POST(req: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }
  const admin = getAdminSupabase();
  if (!admin) {
    // Without the service role, coupons validate at submission time only.
    return NextResponse.json({ ok: false, error: "Coupon will be checked when you place the order." });
  }
  let body: {
    slug?: string;
    code?: string;
    codes?: string[];
    items?: { product_id: string; variant_id: string | null; quantity: number }[];
    shipping_option_id?: string | null;
    buyer_contact?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!body.slug) {
    return NextResponse.json({ ok: false, error: "Enter a code." });
  }
  const { data: form } = await admin
    .from("forms")
    .select("id, settings")
    .eq("slug", body.slug)
    .eq("status", "published")
    .single();
  if (!form) return NextResponse.json({ ok: false, error: "Form not found." });
  const settings = (form.settings as FormSettings | null) ?? null;
  const allowMultiple = Boolean(settings?.allow_multiple_coupons);

  const codes = normalizeCouponCodes(
    [...(body.codes ?? []), ...(body.code ? [body.code] : [])],
    allowMultiple,
  );
  if (codes.length === 0) {
    return NextResponse.json({ ok: false, error: "Enter a code." });
  }
  if (codes.length > MAX_COUPON_CODES) {
    return NextResponse.json({
      ok: false,
      error: `You can use up to ${MAX_COUPON_CODES} coupon codes per order.`,
    });
  }

  const { data: couponRows } = await admin
    .from("coupons")
    .select("*")
    .eq("form_id", form.id)
    .in("code", codes);
  const byCode = new Map(
    ((couponRows ?? []) as Coupon[]).map((c) => [c.code, c]),
  );
  const coupons: Coupon[] = [];
  for (const code of codes) {
    const row = byCode.get(code);
    if (!row) {
      return NextResponse.json({
        ok: false,
        error:
          codes.length > 1
            ? `Coupon code ${code} is not valid.`
            : "That coupon code is not valid.",
      });
    }
    coupons.push(row);
  }

  const [productsRes, promosRes, shippingRes] = await Promise.all([
    admin.from("products").select("*").eq("form_id", form.id).eq("is_active", true),
    admin.from("promotions").select("*").eq("form_id", form.id).eq("is_active", true),
    admin.from("shipping_options").select("*").eq("form_id", form.id).eq("is_active", true),
  ]);
  const shippingOption = body.shipping_option_id
    ? (((shippingRes.data ?? []) as ShippingOption[]).find(
        (s) => s.id === body.shipping_option_id,
      ) ?? null)
    : null;

  const buyerContact = (body.buyer_contact ?? "").trim();
  const couponHistory = buyerContact
    ? await loadCouponHistory(admin, form.id as string, buyerContact, coupons)
    : undefined;

  const priced = priceOrder({
    products: (productsRes.data ?? []) as Product[],
    items: body.items ?? [],
    shippingOption,
    coupons,
    couponHistory,
    promotions: (promosRes.data ?? []) as Promotion[],
    sale: settings?.sale ?? null,
  });
  if (priced.coupon_error) {
    return NextResponse.json({ ok: false, error: priced.coupon_error });
  }
  return NextResponse.json({
    ok: true,
    code: codes[0],
    codes,
    applications: priced.coupon_applications.map((a) => ({
      code: a.coupon.code,
      description: describeCoupon(a.coupon),
      merchandise_cents: a.merchandise_cents,
      shipping_cents: a.shipping_cents,
      discount_cents: a.discount_cents,
    })),
    discount_cents:
      priced.coupon_discount_cents + priced.coupon_shipping_discount_cents,
    merchandise_discount_cents: priced.coupon_discount_cents,
    shipping_discount_cents: priced.coupon_shipping_discount_cents,
    total_cents: priced.total_cents,
  });
}
