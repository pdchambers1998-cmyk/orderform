import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/client";
import { PublicShell } from "@/components/PublicShell";
import SetupNotice from "@/components/SetupNotice";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import {
  checkoutPrefill,
  parseSavedBuyerInfo,
  type CheckoutPrefill,
} from "@/lib/saved-info";
import { DEFAULT_THEME, type BoothForm, type Product, type Promotion, type ShippingOption } from "@/lib/types";
import { normalizePublicImageUrl } from "@/lib/image-url";
import { fetchSoldCounts, goalProducts, type SoldCounts } from "@/lib/sold-goals";

export const dynamic = "force-dynamic";

// Link previews (chat cards, social shares) read these tags. Without
// them a preview falls back to whatever image a crawler happened to
// grab first, which goes stale when the seller changes the cover.
// The preview image is the booth's cover image: the form_header
// block's image, falling back to the theme header image, the same
// resolution the page renderer uses.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  if (!isSupabaseConfigured()) return {};
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  const { data: form } = await supabase
    .from("forms")
    .select("title, description, blocks, theme")
    .eq("slug", slug)
    .eq("status", "published")
    .single();
  if (!form) return {};
  const typedForm = form as Pick<BoothForm, "title" | "description" | "blocks" | "theme">;
  const theme = { ...DEFAULT_THEME, ...(typedForm.theme ?? {}) };
  const headerBlock = (typedForm.blocks ?? []).find((b) => b.type === "form_header");
  const cover =
    normalizePublicImageUrl(headerBlock?.image_url || theme.header_image_url) || undefined;
  const title = typedForm.title || "BoothForm";
  const description = typedForm.description ?? undefined;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      ...(cover ? { images: [cover] } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(cover ? { images: [cover] } : {}),
    },
  };
}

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
  if (!form) {
    // F8: RLS hides drafts/unpublished forms from the anon client, so
    // a missing row here means either "no such booth" or "booth
    // exists but is not live". The service role can tell them apart:
    // an existing-but-unpublished slug gets a branded BoothForm page
    // instead of the bare framework 404; only a truly unknown slug
    // keeps the 404. Without a service-role client we cannot tell,
    // and the 404 stands.
    const admin = getAdminSupabase();
    if (admin) {
      const { data: existing } = await admin
        .from("forms")
        .select("id")
        .eq("slug", slug)
        .maybeSingle();
      if (existing) {
        return (
          <main className="flex min-h-screen items-center justify-center bg-[#FFF6E8] px-4 py-16 text-[#12263A]">
            <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-sm">
              <p className="text-sm font-bold uppercase tracking-widest text-[#E85D1F]">
                BoothForm
              </p>
              <h1 className="mt-3 text-2xl font-bold tracking-tight">
                This booth is not currently available
              </h1>
              <p className="mt-2 text-sm leading-6 text-neutral-600">
                The seller has not opened this booth right now. If you
                were sent this link for a sale, check back soon or reach
                out to the seller for a fresh link.
              </p>
              <p className="mt-5">
                <Link href="/" className="font-semibold underline">
                  Go to BoothForm
                </Link>
              </p>
            </div>
          </main>
        );
      }
    }
    notFound();
  }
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

  const typedProducts = (products.data ?? []) as Product[];

  // Sold goal counts (migration-2026-12-18-sold-goals.sql): one RPC
  // call for the whole form, only when a product actually has a goal.
  // The order tables are not anon-readable, so the counts come from
  // the SECURITY DEFINER product_sold_counts function; when it does
  // not exist yet the call fails and soldCounts stays null, which the
  // renderers read as "no goal bars" (graceful degradation).
  let soldCounts: SoldCounts | null = null;
  if (goalProducts(typedProducts).length > 0) {
    soldCounts = await fetchSoldCounts(supabase, typedForm.id);
  }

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
      products={typedProducts}
      shippingOptions={(shipping.data ?? []) as ShippingOption[]}
      promotions={(promotions.data ?? []) as Promotion[]}
      prefill={prefill}
      soldCounts={soldCounts}
    />
  );
}
