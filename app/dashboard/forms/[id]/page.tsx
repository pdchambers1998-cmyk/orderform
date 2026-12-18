import { notFound } from "next/navigation";
import { getServerSupabase } from "@/lib/supabase/server";
import FormBuilder from "@/components/FormBuilder";
import type { Coupon, BoothForm, Product, Promotion, ShippingOption } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function EditFormPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await getServerSupabase();
  if (!supabase) return null; // layout renders the setup notice instead
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: form } = await supabase.from("forms").select("*").eq("id", id).single();
  if (!form) notFound();

  const [products, shipping, coupons, promotions] = await Promise.all([
    supabase.from("products").select("*").eq("form_id", id).order("sort_order", { ascending: true }),
    supabase.from("shipping_options").select("*").eq("form_id", id).order("sort_order", { ascending: true }),
    supabase.from("coupons").select("*").eq("form_id", id),
    supabase.from("promotions").select("*").eq("form_id", id),
  ]);

  return (
    <div className="relative left-1/2 w-[min(97vw,1500px)] -translate-x-1/2">
      <FormBuilder
        userId={user!.id}
        initialForm={form as BoothForm}
        initialProducts={(products.data ?? []) as Product[]}
        initialShipping={(shipping.data ?? []) as ShippingOption[]}
        initialCoupons={(coupons.data ?? []) as Coupon[]}
        initialPromotions={(promotions.data ?? []) as Promotion[]}
      />
    </div>
  );
}
