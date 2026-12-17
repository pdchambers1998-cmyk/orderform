import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/client";
import PublicOrderForm from "@/components/PublicOrderForm";
import Storefront from "@/components/Storefront";
import SetupNotice from "@/components/SetupNotice";
import { backgroundCss, FONT_STACKS, isDarkBackground, isManifestTheme, MANIFEST } from "@/lib/themes";
import { ManifestTitle } from "@/components/Manifest";
import { DEFAULT_THEME, formMode, type EzForm, type FormTheme, type Product, type Promotion, type ShippingOption } from "@/lib/types";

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

/**
 * The public page composition. With a non-image background the content sits
 * directly on the themed page, as always. With an image background
 * (EZFormz PTX composition) the photo fills the whole page behind, and the
 * form/storefront floats on top inside a centered card with a solid
 * surface, rounded corners, and a strong soft shadow; the header image
 * becomes a banner across the top INSIDE that card.
 */
export function PublicShell({
  form,
  theme,
  products,
  shippingOptions,
  promotions,
}: {
  form: EzForm;
  theme: FormTheme;
  products: Product[];
  shippingOptions: ShippingOption[];
  promotions: Promotion[];
}) {
  const dark = isDarkBackground(theme);
  const hasHeaderBlock = form.blocks.some((b) => b.type === "form_header");
  const storefront = formMode(form) === "storefront";
  const imageBg = theme.background.kind === "image";
  const manifest = isManifestTheme(theme);

  const modeContent = storefront ? (
    <Storefront
      form={{ ...form, theme }}
      products={products}
      shippingOptions={shippingOptions}
      promotions={promotions}
    />
  ) : (
    <>
      {!hasHeaderBlock &&
        (manifest ? (
          <header className="mb-6">
            <ManifestTitle title={form.title} description={form.description} size="text-3xl" />
          </header>
        ) : (
          <header className="mb-6">
            <h1 className="text-2xl font-bold tracking-tight">{form.title}</h1>
            {form.description && (
              <p className="mt-2 whitespace-pre-wrap opacity-80">{form.description}</p>
            )}
          </header>
        ))}
      <PublicOrderForm
        form={form}
        products={products}
        shippingOptions={shippingOptions}
        promotions={promotions}
      />
    </>
  );

  const mainProps = {
    className: `min-h-screen ${dark ? "text-neutral-100" : "text-neutral-900"}`,
    style: {
      background: backgroundCss(theme),
      fontFamily: FONT_STACKS[theme.font] ?? FONT_STACKS.sans,
    },
  };

  if (!imageBg) {
    return (
      <main {...mainProps}>
        {theme.header_image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={theme.header_image_url} alt="" className="h-40 w-full object-cover sm:h-56" />
        )}
        {storefront ? (
          <div className="mx-auto w-full max-w-5xl px-4 py-8">{modeContent}</div>
        ) : (
          <div className="mx-auto w-full max-w-xl px-4 py-8">{modeContent}</div>
        )}
      </main>
    );
  }

  return (
    <main {...mainProps}>
      <div
        className={`mx-auto w-full px-3 py-6 sm:px-4 sm:py-12 ${
          storefront ? "max-w-6xl" : "max-w-3xl"
        }`}
      >
        <div
          className="overflow-hidden rounded-[24px] text-neutral-900 shadow-[0_24px_70px_rgba(0,0,0,0.50)]"
          style={{
            backgroundColor: manifest ? MANIFEST.paper : "#ffffff",
            ...(manifest ? { border: `2px solid ${MANIFEST.ink}` } : {}),
          }}
        >
          {theme.header_image_url && (storefront || !form.settings?.cover_step) && (
            // With a cover step, the cover renders this same image inside
            // its own card (coverImage falls back to the theme header), so
            // the shell banner would duplicate it.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={theme.header_image_url} alt="" className="h-40 w-full object-cover sm:h-56" />
          )}
          <div className={storefront ? "px-4 py-8 sm:px-8" : "mx-auto w-full max-w-xl px-4 py-8"}>
            {modeContent}
          </div>
        </div>
      </div>
    </main>
  );
}
