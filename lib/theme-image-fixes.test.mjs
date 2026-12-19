// Unit tests for the Vial-N-Go fix round 2 (2026-12-18):
// (1) normalizePublicImageUrl — a stored Supabase Storage public URL
//     on a foreign project host (the form_header banner that rendered
//     broken) is rewritten onto the configured project, path intact;
//     every other URL shape passes through untouched.
// (2) colorSchemeForTheme / explicitCardColors — the public page
//     declares the seller theme's own color scheme so an OS-dark
//     browser's auto-dark cannot rewrite the palette, and a seller-set
//     surface/text color drives the cards, not just the page.
// Run: node --test lib/theme-image-fixes.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "node:module";

register("./test-alias-loader.mjs", import.meta.url);

const GOOD = "https://sluifksxtwjatmrowjka.supabase.co";
const BAD = "https://qfxfbylbykjjxndxckgc.supabase.co";
const PATH = "/storage/v1/object/public/form-images/f5433cf8-adb5-4271-986b-1d2be407ea78/banner-storefront-mvsl9lho.webp";

// lib/supabase/client reads the public env vars at module load; point
// them at the real project so the modules under test resolve their
// default configured URL the way production does.
process.env.NEXT_PUBLIC_SUPABASE_URL = GOOD;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";

const { normalizePublicImageUrl } = await import("./image-url.ts");
const { productImages } = await import("./types.ts");
const { backgroundCss, colorSchemeForTheme, explicitCardColors } = await import("./themes.ts");

// ------------------------------------------------------- bug 1: hosts
test("normalizePublicImageUrl: foreign supabase host is rewritten to the configured project, path intact", () => {
  assert.equal(normalizePublicImageUrl(`${BAD}${PATH}`, GOOD), `${GOOD}${PATH}`);
});

test("normalizePublicImageUrl: configured-project URL passes through unchanged", () => {
  const u = `${GOOD}/storage/v1/object/public/product-images/owner/theme/banner.webp`;
  assert.equal(normalizePublicImageUrl(u, GOOD), u);
});

test("normalizePublicImageUrl: non-Supabase hotlinks are untouched (seller URL fields, picsum demo art)", () => {
  const u = "https://picsum.photos/seed/delta-dark2/1600/1200";
  assert.equal(normalizePublicImageUrl(u, GOOD), u);
});

test("normalizePublicImageUrl: signed storage URLs and non-storage supabase paths are untouched", () => {
  const signed = `${BAD}/storage/v1/object/sign/product-images/x.webp?token=abc`;
  assert.equal(normalizePublicImageUrl(signed, GOOD), signed);
  const rest = `${BAD}/rest/v1/forms`;
  assert.equal(normalizePublicImageUrl(rest, GOOD), rest);
});

test("normalizePublicImageUrl: query strings survive the rewrite; empty/garbage input passes through", () => {
  assert.equal(
    normalizePublicImageUrl(`${BAD}${PATH}?v=2`, GOOD),
    `${GOOD}${PATH}?v=2`,
  );
  assert.equal(normalizePublicImageUrl("", GOOD), "");
  assert.equal(normalizePublicImageUrl(null, GOOD), "");
  assert.equal(normalizePublicImageUrl("not a url", GOOD), "not a url");
});

test("productImages: stored foreign-host photo URLs come out on the configured project", () => {
  const p = { image_url: `${BAD}${PATH}`, image_urls: [] };
  const out = productImages(p);
  assert.equal(out.length, 1);
  assert.ok(out[0].startsWith("https://"));
  assert.ok(!out[0].includes("qfxfbylbykjjxndxckgc"));
  assert.ok(out[0].endsWith("/banner-storefront-mvsl9lho.webp"));
});

test("backgroundCss: an image background URL is host-normalized inside the CSS", () => {
  const css = backgroundCss({ background: { kind: "image", value: `${BAD}${PATH}` } });
  assert.ok(!css.includes("qfxfbylbykjjxndxckgc"));
  assert.ok(css.includes("/form-images/f5433cf8-adb5-4271-986b-1d2be407ea78/banner-storefront-mvsl9lho.webp"));
});

// ------------------------------------------------- bug 2: color scheme
const vialNGoTheme = {
  preset: "holiday-pastel",
  background: { kind: "solid", value: "#fff6e8", value2: "#ecfdf5" },
  surface_color: "#ffffff",
  text_color: "#1d2731",
};

test("colorSchemeForTheme: Vial-N-Go's light theme declares light (its palette wins under OS dark mode)", () => {
  assert.equal(colorSchemeForTheme(vialNGoTheme), "light");
});

test("colorSchemeForTheme: intrinsically dark themes declare dark", () => {
  assert.equal(
    colorSchemeForTheme({ preset: "midnight", background: { kind: "solid", value: "#14161c" } }),
    "dark",
  );
  assert.equal(
    colorSchemeForTheme({ preset: "holiday-halloween", background: { kind: "solid", value: "#1c1410" } }),
    "dark",
  );
  assert.equal(
    colorSchemeForTheme({ preset: "clean", background: { kind: "image", value: "https://x/y.webp" } }),
    "dark",
  );
  assert.equal(
    colorSchemeForTheme({ preset: "clean", background: { kind: "solid", value: "#f6f7f5" } }),
    "light",
  );
});

test("explicitCardColors: seller-set surface and text colors become inline card colors", () => {
  assert.deepEqual(explicitCardColors(vialNGoTheme), {
    backgroundColor: "#ffffff",
    color: "#1d2731",
  });
});

test("explicitCardColors: unset fields contribute nothing (unthemed cards unchanged)", () => {
  assert.deepEqual(explicitCardColors({ preset: "clean", background: { kind: "solid", value: "#f6f7f5" } }), {});
  assert.deepEqual(explicitCardColors({ surface_color: "#fff6e8" }), { backgroundColor: "#fff6e8" });
});
