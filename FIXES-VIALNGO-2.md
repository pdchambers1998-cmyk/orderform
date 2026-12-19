# FIXES-VIALNGO-2 — image host + dark-mode fix round (2026-12-18)

Two platform bugs evidenced on the Vial-N-Go booth
(`f5433cf8-adb5-4271-986b-1d2be407ea78`) after its launch: the cover
image rendered broken from a foreign Supabase host, and the booth's
light palette rendered near-black on a phone in OS dark mode. Both
are fixed in code; the booth's data needed no changes this round.

## Bug 1 — a stored image URL pointed at the wrong Supabase project

**Evidence.** The live page's cover image was
`https://qfxfbylbykjjxndxckgc.supabase.co/storage/v1/object/public/form-images/<form-id>/banner-storefront-mvsl9lho.webp`.
That host does not resolve at all (curl 000), so the cover step
showed a broken-image placeholder. Every other image from the same
build session (theme header, product photos, the image block) used
the app's project, `sluifksxtwjatmrowjka.supabase.co`, bucket
`product-images`, and rendered fine.

**Root cause.** There is no divergent upload path in the app: every
upload (builder product photos, block images, theme images) goes
through the single browser client in `lib/supabase/client.ts`
(`NEXT_PUBLIC_SUPABASE_URL`) into the `product-images` bucket, and
public URLs are minted by that client's `getPublicUrl()`. Nothing in
the repo references a `form-images` bucket or the foreign host, and
the foreign URL's path shape (`form-images/<form-id>/<name>-<rand>`)
matches no in-app upload path (in-app paths are
`<owner-id>/theme/...`, `<owner-id>/block-...`, `<owner-id>/<uuid>-...`).
The bad URL therefore entered as *stored data* written outside the
app's upload flow during the build session, and a later in-app save
overwrote the form_header block with the correct theme-header URL —
by the time of this round the database no longer contained it (see
the audit), but the page had already been screenshotted broken, and
nothing in the renderers defended against a stored URL on the wrong
host.

**Fix.** Render-time host normalization, `normalizePublicImageUrl()`
in the new `lib/image-url.ts`: any `*.supabase.co` Storage *public*
object URL whose host is not the configured project is rewritten
onto the configured project's origin, path and query unchanged.
Signed URLs, non-storage Supabase paths, non-Supabase hotlinks
(seller-pasted URLs, picsum demo art), and non-URL strings pass
through untouched. It is applied at every public surface that renders
a stored image:

- `lib/types.ts` `productImages()` (covers both public renderers,
  the storefront detail gallery, and the lightbox),
- `lib/themes.ts` `backgroundCss()` for image backgrounds,
- `components/PublicShell.tsx` (theme header banner ×2, treated
  background layer),
- `components/PublicOrderForm.tsx` (cover-step image, form_header
  block image and logo),
- `components/Storefront.tsx` (form_header block image),
- `components/form-ui.tsx` (image blocks, image-choice options),
- `app/store/[ownerId]/page.tsx` (booth cover thumbnails).

**Audit (Supabase REST, service role, keys never printed).** Scanned
all 6 forms (full `theme` + `blocks` JSON) and all 41 products
(`image_url`, `image_urls`) for `qfxfbylbykjjxndxckgc`: **0 hits**.
Across the same data, 58 Supabase URLs exist and every one is on the
configured project. No fields were patched. For the record, the
original bad URL's path transplanted onto the good host returns 400
(the good project has no `form-images` bucket), so the patch step
would not have applied to it anyway; the object the seller meant is
the theme-header upload, which the block already references.

## Bug 2 — OS dark mode discarded the seller's palette

**Evidence.** Vial-N-Go's theme stores background `#fff6e8`, surface
`#ffffff`, text `#1d2731`. On a phone with OS dark mode on, the
public page rendered near-black surfaces with white text; the
photos and the saturated orange Next button rendered true.

**Root cause.** The public renderers contain no dark variant of
their own — no `prefers-color-scheme` rules in `globals.css`, no
Tailwind `dark:` classes in the public components; page background
and text are inline styles from the theme, and cards were
`bg-white text-neutral-900`. But nothing *declared* a color scheme,
so the viewing browser's algorithmic auto-dark (Chrome/WebView
"darken web content") rewrote the light palette: light surfaces to
near-black, dark text to white, images and saturated colors left
alone — exactly the screenshot's fingerprint. A second, related
defect: `theme.surface_color` was only honored by the
image-background floating card in `PublicShell`; in the list and
store layouts the cards hardcoded `bg-white`, so an explicit surface
color was silently ignored even in light mode.

**Fix.**

- `colorSchemeForTheme()` (lib/themes.ts): PublicShell's page root
  now carries `color-scheme` set to the theme's own scheme —
  `"light"` for light themes, `"dark"` for the intrinsically dark
  ones (`isDarkBackground`: midnight, halloween, image background).
  Per the CSS spec, a single-scheme declaration opts the subtree out
  of UA auto-dark rewriting, so the seller's palette renders as
  picked under both OS schemes; dark themes still get matching
  native controls/scrollbars. Scoped to the public form root (the
  builder preview shares PublicShell and inherits it); the rest of
  the app keeps the UA default.
- `explicitCardColors()` (lib/themes.ts): a seller-set
  `surface_color` / `text_color` now lands as inline `backgroundColor`
  / `color` in the card style of all three buyer renderers
  (PublicOrderForm, Storefront, CheckoutForm), winning over the
  hardcoded `bg-white text-neutral-900` class. Unset fields add
  nothing, so unthemed cards are byte-identical to before. (Manifest
  cards keep their signature paper/ink, by design.)

**Verification.** The token logic is pinned by unit tests (below).
For the rendered page I drove the locally cached Chromium over CDP
(`hidden/scripts/verify-dark-mode.mjs`, phone viewport, dark scheme
emulated): this headless build does **not** implement the auto-dark
algorithm — `Emulation.setAutoDarkModeOverride` and
`--enable-features=WebContentsForceDark` both left a known-vulnerable
control page un-darkened — so the phone's rewriting itself could not
be reproduced here, and I am not claiming it was. What was verified
on the live page after deploy, under dark-scheme emulation: the page
root's computed `color-scheme` is `light` (pre-fix: `normal`), the
computed page background is `rgb(255, 246, 232)` = `#fff6e8`, the
cover card's computed background is `rgb(255, 255, 255)` =
`#ffffff`, and its text color is the theme's `#1d2731` — the stored
palette, intact, with the opt-out declaration in place.

## Tests

New: `lib/theme-image-fixes.test.mjs`, 11 tests — host rewrite with
path/query intact, configured-host passthrough, hotlink/signed/
non-storage passthrough, garbage input, `productImages` and
`backgroundCss` integration, `colorSchemeForTheme` for the Vial-N-Go
theme and the dark presets, `explicitCardColors` set/unset behavior.
Full suite: **110/110** (99 before this round). `npx tsc --noEmit`
clean; production build passes.
