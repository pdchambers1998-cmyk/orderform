import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/client";
import { PublicShell } from "@/components/PublicShell";
import SetupNotice from "@/components/SetupNotice";
import { getServerSupabase } from "@/lib/supabase/server";
import {
  checkoutPrefill,
  parseSavedBuyerInfo,
  type CheckoutPrefill,
} from "@/lib/saved-info";
import { DEFAULT_THEME, type BoothForm, type Product, type Promotion, type ShippingOption } from "@/lib/types";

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
  const typedForm = form as BoothForm;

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

  // Saved checkout info (P1-12): a signed-in buyer's saved information
  // pre-fills this form (and every other form) - name, contact, and
  // shipping address - as editable starting values. Guests get no
  // prefill. The profile read goes through the buyer's own session
  // (profiles are RLS read-own); before the buyer-accounts migration
  // runs the saved_buyer_info column is missing, the read errors, and
  // the prefill falls back to the account email alone.
  let prefill: CheckoutPrefill | null = null;
  try {
    const serverClient = await getServerSupabase();
    if (serverClient) {
      const {
        data: { user },
      } = await serverClient.auth.getUser();
      if (user) {
        const { data: profile } = await serverClient
          .from("profiles")
          .select("saved_buyer_info")
          .eq("id", user.id)
          .single();
        prefill = checkoutPrefill(
          parseSavedBuyerInfo(profile?.saved_buyer_info),
          user.email ?? null,
        );
      }
    }
  } catch {
    prefill = null;
  }

  return (
    <PublicShell
      form={typedForm}
      theme={theme}
      products={(products.data ?? []) as Product[]}
      shippingOptions={(shipping.data ?? []) as ShippingOption[]}
      promotions={(promotions.data ?? []) as Promotion[]}
      prefill={prefill}
    />
  );
}
