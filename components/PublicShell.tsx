import PublicOrderForm from "@/components/PublicOrderForm";
import Storefront from "@/components/Storefront";
import type { CheckoutPrefill } from "@/lib/saved-info";
import type { SoldCounts } from "@/lib/sold-goals";
import { backgroundCss, colorSchemeForTheme, FONT_STACKS, isDarkBackground, isManifestTheme, MANIFEST } from "@/lib/themes";
import { normalizePublicImageUrl } from "@/lib/image-url";
import { ManifestTitle } from "@/components/Manifest";
import { productLayout, productSoldOut, type BoothForm, type FormTheme, type Product, type Promotion, type ShippingOption } from "@/lib/types";

/**
 * The public page composition, shared by the live page (/f/[slug]) and the
 * builder preview (/dashboard/forms/[id]/preview) so what the seller
 * previews is byte-for-byte the renderer buyers get. With a non-image
 * background the content sits directly on the themed page, as always. With
 * an image background (reference-form composition) the photo fills the whole
 * page behind, and the form/storefront floats on top inside a centered card
 * with a solid surface, rounded corners, and a strong soft shadow; the
 * header image becomes a banner across the top INSIDE that card.
 *
 * `preview` renders the same tree with ordering disabled: no submission,
 * no proof upload, no draft/cart persistence (see the renderers).
 */
export function PublicShell({
  form,
  theme,
  products,
  shippingOptions,
  promotions,
  preview = false,
  prefill = null,
  soldCounts = null,
}: {
  form: BoothForm;
  theme: FormTheme;
  products: Product[];
  shippingOptions: ShippingOption[];
  promotions: Promotion[];
  preview?: boolean;
  /** Signed-in buyer's saved checkout info (P1-12); null for guests and previews. */
  prefill?: CheckoutPrefill | null;
  /** Sold goal counts from product_sold_counts; null = no goal bars. */
  soldCounts?: SoldCounts | null;
}) {
  const dark = isDarkBackground(theme);
  const hasHeaderBlock = form.blocks.some((b) => b.type === "form_header");
  const storefront = productLayout(form) === "store";
  const imageBg = theme.background.kind === "image";
  const manifest = isManifestTheme(theme);

  const visibleProducts = form.settings?.hide_sold_out
    ? products.filter((p) => !productSoldOut(p))
    : products;
  const modeContent = storefront ? (
    <Storefront
      form={{ ...form, theme }}
      products={visibleProducts}
      shippingOptions={shippingOptions}
      promotions={promotions}
      preview={preview}
      prefill={prefill}
      soldCounts={soldCounts}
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
        products={visibleProducts}
        shippingOptions={shippingOptions}
        promotions={promotions}
        preview={preview}
        prefill={prefill}
        soldCounts={soldCounts}
      />
    </>
  );

  // Background sub-tab treatments (builder rebuild): only when the
  // seller set one does the image render as a treated layer (blur /
  // image opacity / color overlay); otherwise the page background is
  // exactly the themed CSS it has always been.
  const customBg =
    imageBg &&
    (theme.bg_blur != null || theme.bg_image_opacity != null || theme.bg_overlay_opacity != null);
  const mainProps = {
    className: `relative min-h-screen ${dark ? "text-neutral-100" : "text-neutral-900"}`,
    style: {
      background: customBg ? "#111111" : backgroundCss(theme),
      fontFamily: FONT_STACKS[theme.font] ?? FONT_STACKS.sans,
      // Declare the theme's own color scheme so an OS-dark browser's
      // auto-dark rewriting cannot override the seller's palette
      // (lib/themes colorSchemeForTheme).
      colorScheme: colorSchemeForTheme(theme),
      ...(theme.text_color ? { color: theme.text_color } : {}),
    },
  };
  const bgLayer = customBg ? (
    <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={normalizePublicImageUrl(theme.background.value)}
        alt=""
        className="h-full w-full object-cover"
        style={{
          filter: theme.bg_blur ? `blur(${theme.bg_blur}px)` : undefined,
          opacity: theme.bg_image_opacity != null ? theme.bg_image_opacity / 100 : undefined,
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          backgroundColor: theme.bg_overlay_color ?? "#ffffff",
          opacity: (theme.bg_overlay_opacity ?? 0) / 100,
        }}
      />
    </div>
  ) : null;

  if (!imageBg) {
    return (
      <main {...mainProps}>
        {theme.header_image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={normalizePublicImageUrl(theme.header_image_url)} alt="" className="h-40 w-full object-cover sm:h-56" />
        )}
        {storefront ? (
          <div className="mx-auto w-full max-w-5xl px-4 py-8">{modeContent}</div>
        ) : (
          <div
            className="mx-auto w-full px-4 py-8"
            style={{ maxWidth: theme.form_width ?? 576 }}
          >
            {modeContent}
          </div>
        )}
      </main>
    );
  }

  return (
    <main {...mainProps}>
      {bgLayer}
      <div
        className={`relative mx-auto w-full px-3 py-6 sm:px-4 sm:py-12 ${
          storefront ? "max-w-6xl" : "max-w-3xl"
        }`}
      >
        <div
          className="overflow-hidden rounded-[24px] text-neutral-900 shadow-[0_24px_70px_rgba(0,0,0,0.50)]"
          style={{
            backgroundColor: manifest ? MANIFEST.paper : (theme.surface_color ?? "#ffffff"),
            ...(manifest ? { border: `2px solid ${MANIFEST.ink}` } : {}),
          }}
        >
          {theme.header_image_url && (storefront || !form.settings?.cover_step) && (
            // With a cover step, the cover renders this same image inside
            // its own card (coverImage falls back to the theme header), so
            // the shell banner would duplicate it.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={normalizePublicImageUrl(theme.header_image_url)} alt="" className="h-40 w-full object-cover sm:h-56" />
          )}
          <div
            className={storefront ? "px-4 py-8 sm:px-8" : "mx-auto w-full px-4 py-8"}
            style={storefront ? undefined : { maxWidth: theme.form_width ?? 576 }}
          >
            {modeContent}
          </div>
        </div>
      </div>
    </main>
  );
}
