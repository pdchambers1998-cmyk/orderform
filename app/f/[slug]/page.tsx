import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/client";
import { PublicShell } from "@/components/PublicShell";
import SetupNotice from "@/components/SetupNotice";
import { DEFAULT_THEME, type EzForm, type Product, type Promotion, type ShippingOption } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PublicFormPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!isSupabaseConfigured()) {
    return (
      <main className="px-4">
        <SetupNotice />
      </main>
    );
  }

  // Anon client: RLS only exposes published forms and their public children.
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  const { data: form } = await supabase
    .from("forms")
    .select("*")
    .eq("slug", slug)
    .eq("status", "published")
    .single();
  if (!form) notFound();
  const typedForm = form as EzForm;

  const [products, shipping, promotions] = await Promise.all([
    supabase
      .from("products")
      .select("*")
      .eq("form_id", typedForm.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("shipping_options")
      .select("*")
      .eq("form_id", typedForm.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase.from("promotions").select("*").eq("form_id", typedForm.id).eq("is_active", true),
  ]);

  const theme = { ...DEFAULT_THEME, ...(typedForm.theme ?? {}) };

  return (
    <PublicShell
      form={typedForm}
      theme={theme}
      products={(products.data ?? []) as Product[]}
      shippingOptions={(shipping.data ?? []) as ShippingOption[]}
      promotions={(promotions.data ?? []) as Promotion[]}
    />
  );
}
