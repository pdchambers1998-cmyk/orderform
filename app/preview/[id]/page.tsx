import { notFound, redirect } from "next/navigation";
import { getServerSupabase } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import FormPreview from "@/components/FormPreview";
import SetupNotice from "@/components/SetupNotice";
import type { PreviewSnapshot } from "@/lib/preview";
import type { BoothForm, Product, Promotion, ShippingOption } from "@/lib/types";
import { fetchSoldCounts, goalProducts, type SoldCounts } from "@/lib/sold-goals";

export const dynamic = "force-dynamic";

/**
 * Builder live preview (P0-1): /preview/<form-id>.
 *
 * Auth matches the builder exactly: a signed-in user, and the form read
 * goes through RLS, whose forms policies only expose rows the user owns
 * or collaborates on. Unauthenticated visitors are redirected to /login;
 * signed-in non-members get a 404 (their select returns no row), never a
 * render. The route lives outside /dashboard so the preview is a true
 * full-screen surface (no dashboard nav/frame); it therefore performs the
 * same getUser check the dashboard layout performs.
 *
 * This page loads the SAVED state (active rows only, like the public
 * page) as the fallback. The builder's unsaved-state snapshot, when
 * present, is swapped in client-side by FormPreview (see lib/preview.ts).
 */
export default async function FormPreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isSupabaseConfigured()) {
    return (
      <main className="px-4">
        <SetupNotice />
      </main>
    );
  }
  const supabase = await getServerSupabase();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: form } = await supabase.from("forms").select("*").eq("id", id).single();
  if (!form) notFound();
  const typedForm = form as BoothForm;

  const [products, shipping, promotions] = await Promise.all([
    supabase
      .from("products")
      .select("*")
      .eq("form_id", id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("shipping_options")
      .select("*")
      .eq("form_id", id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase.from("promotions").select("*").eq("form_id", id).eq("is_active", true),
  ]);

  const typedProducts = (products.data ?? []) as Product[];

  // Sold goal counts for the preview's goal bars: the RPC is granted
  // to authenticated, and this page's client is the signed-in seller.
  // Null when the migration has not run (no bars), like the public page.
  let soldCounts: SoldCounts | null = null;
  if (goalProducts(typedProducts).length > 0) {
    soldCounts = await fetchSoldCounts(supabase, id);
  }

  const fallback: PreviewSnapshot = {
    version: 1,
    saved_at: Date.now(),
    base_updated_at: typedForm.updated_at,
    form: typedForm,
    products: typedProducts,
    shipping_options: (shipping.data ?? []) as ShippingOption[],
    promotions: (promotions.data ?? []) as Promotion[],
  };

  return <FormPreview fallback={fallback} soldCounts={soldCounts} />;
}
