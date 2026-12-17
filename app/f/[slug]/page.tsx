import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/client";
import PublicOrderForm from "@/components/PublicOrderForm";
import Storefront from "@/components/Storefront";
import SetupNotice from "@/components/SetupNotice";
import { backgroundCss, FONT_STACKS, isDarkBackground, isManifestTheme } from "@/lib/themes";
import { ManifestTitle } from "@/components/Manifest";
import { DEFAULT_THEME, formMode, type EzForm, type Product, type Promotion, type ShippingOption } from "@/lib/types";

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
  const dark = isDarkBackground(theme);
  const hasHeaderBlock = typedForm.blocks.some((b) => b.type === "form_header");
  const storefront = formMode(typedForm) === "storefront";
  const productRows = (products.data ?? []) as Product[];
  const shippingRows = (shipping.data ?? []) as ShippingOption[];
  const promoRows = (promotions.data ?? []) as Promotion[];

  return (
    <main
      className={`min-h-screen ${dark ? "text-neutral-100" : "text-neutral-900"}`}
      style={{
        background: backgroundCss(theme),
        fontFamily: FONT_STACKS[theme.font] ?? FONT_STACKS.sans,
      }}
    >
      {theme.header_image_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={theme.header_image_url} alt="" className="h-40 w-full object-cover sm:h-56" />
      )}
      {storefront ? (
        <div className="mx-auto w-full max-w-5xl px-4 py-8">
          <Storefront
            form={{ ...typedForm, theme }}
            products={productRows}
            shippingOptions={shippingRows}
            promotions={promoRows}
          />
        </div>
      ) : (
        <div className="mx-auto w-full max-w-xl px-4 py-8">
          {!hasHeaderBlock &&
            (isManifestTheme(theme) ? (
              <header className="mb-6">
                <ManifestTitle title={typedForm.title} description={typedForm.description} size="text-3xl" />
              </header>
            ) : (
              <header className="mb-6">
                <h1 className="text-2xl font-bold tracking-tight">{typedForm.title}</h1>
                {typedForm.description && (
                  <p className="mt-2 whitespace-pre-wrap opacity-80">{typedForm.description}</p>
                )}
              </header>
            ))}
          <PublicOrderForm
            form={typedForm}
            products={productRows}
            shippingOptions={shippingRows}
            promotions={promoRows}
          />
        </div>
      )}
    </main>
  );
}
