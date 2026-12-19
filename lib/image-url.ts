import { SUPABASE_URL } from "./supabase/client";

/**
 * Stored-image host normalization (Vial-N-Go fix round 2, 2026-12-18).
 *
 * Every upload the app performs goes through the one browser Supabase
 * client (lib/supabase/client, NEXT_PUBLIC_SUPABASE_URL) into the
 * "product-images" bucket, and public URLs are minted by that client's
 * getPublicUrl(), so an in-app upload can only ever produce a URL on
 * the configured project. A stored URL can still point at a DIFFERENT
 * Supabase project host, though: URLs also enter the data as pasted
 * values (the builder's image URL fields, the API), and during the
 * Vial-N-Go build the form_header block carried a public URL on an
 * unreachable foreign project host (bucket "form-images", a bucket the
 * app never writes to). The object the seller meant exists on the
 * configured project under the same storage path, but the foreign host
 * does not resolve, so the live page rendered a broken image.
 *
 * normalizePublicImageUrl() is the render-time half of the fix: any
 * Supabase Storage PUBLIC object URL whose host is a *.supabase.co
 * host other than the configured project is rewritten onto the
 * configured project's origin, path unchanged. URLs already on the
 * configured project, non-Supabase URLs (seller hotlinks like
 * picsum.photos), signed URLs, and non-URL strings pass through
 * untouched. Applied by every public surface that renders a stored
 * image: product photos (lib/types productImages), the theme header
 * and image backgrounds (components/PublicShell, lib/themes
 * backgroundCss), the cover-step image (components/PublicOrderForm),
 * and image blocks / image choices (components/form-ui).
 */
const STORAGE_PUBLIC_PREFIX = "/storage/v1/object/public/";

export function normalizePublicImageUrl(
  url: string | null | undefined,
  configuredUrl: string = SUPABASE_URL,
): string {
  if (!url) return "";
  let parsed: URL;
  let configured: URL;
  try {
    parsed = new URL(url);
    configured = new URL(configuredUrl);
  } catch {
    return url;
  }
  if (parsed.origin === configured.origin) return url;
  if (!parsed.hostname.endsWith(".supabase.co")) return url;
  if (!parsed.pathname.startsWith(STORAGE_PUBLIC_PREFIX)) return url;
  return `${configured.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
}
