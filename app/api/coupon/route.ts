import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { priceOrder } from "@/lib/pricing";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import type { Coupon, FormSettings, Product, Promotion } from "@/lib/types";

// POST /api/coupon { slug, code, items } - live coupon check for buyers.
// Returns the discount the code would give on the current cart. Codes are
// never listed publicly; this only answers for a code the buyer typed.
export async function POST(req: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }
  const admin = getAdminSupabase();
  if (!admin) {
    // Without the service role, coupons validate at submission time only.
    return NextResponse.json({ ok: false, error: "Coupon will be checked when you place the order." });
  }
  let body: { slug?: string; code?: string; items?: { product_id: string; variant_id: string | null; quantity: number }[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const code = (body.code ?? "").trim().toUpperCase();
  if (!code || !body.slug) {
    return NextResponse.json({ ok: false, error: "Enter a code." });
  }
  const { data: form } = await admin
    .from("forms")
    .select("id, settings")
    .eq("slug", body.slug)
    .eq("status", "published")
    .single();
  if (!form) return NextResponse.json({ ok: false, error: "Form not found." });

  const { data: couponRow } = await admin
    .from("coupons")
    .select("*")
    .eq("form_id", form.id)
    .eq("code", code)
    .maybeSingle();
  if (!couponRow) return NextResponse.json({ ok: false, error: "That code is not valid." });

  const [productsRes, promosRes] = await Promise.all([
    admin.from("products").select("*").eq("form_id", form.id).eq("is_active", true),
    admin.from("promotions").select("*").eq("form_id", form.id).eq("is_active", true),
  ]);
  const priced = priceOrder({
    products: (productsRes.data ?? []) as Product[],
    items: body.items ?? [],
    coupon: couponRow as Coupon,
    promotions: (promosRes.data ?? []) as Promotion[],
    sale: (form.settings as FormSettings | null)?.sale ?? null,
  });
  if (priced.coupon_error) return NextResponse.json({ ok: false, error: priced.coupon_error });
  return NextResponse.json({
    ok: true,
    code,
    discount_cents: priced.coupon_discount_cents,
    total_cents: priced.total_cents,
  });
}
