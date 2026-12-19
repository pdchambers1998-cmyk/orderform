import type { CSSProperties } from "react";
import { normalizePublicImageUrl } from "./image-url";
import type { FormTheme } from "./types";

export interface ThemePreset {
  id: string;
  name: string;
  theme: FormTheme;
}

const base: FormTheme = {
  preset: "clean",
  primary_color: "#0e7a4f",
  font: "sans",
  background: { kind: "solid", value: "#f6f7f5" },
  block_border_style: "shadow",
  block_radius: 16,
  powered_by: true,
};

export const THEME_PRESETS: ThemePreset[] = [
  { id: "clean", name: "Clean (default)", theme: { ...base } },
  {
    id: "midnight",
    name: "Midnight",
    theme: {
      ...base,
      preset: "midnight",
      primary_color: "#7c9aff",
      background: { kind: "solid", value: "#14161c" },
      block_border_style: "solid",
    },
  },
  {
    id: "sunset",
    name: "Sunset gradient",
    theme: {
      ...base,
      preset: "sunset",
      primary_color: "#e4572e",
      background: { kind: "gradient", value: "#ffecd2", value2: "#fcb69f" },
    },
  },
  {
    id: "ocean",
    name: "Ocean gradient",
    theme: {
      ...base,
      preset: "ocean",
      primary_color: "#0369a1",
      background: { kind: "gradient", value: "#e0f2fe", value2: "#bae6fd" },
    },
  },
  {
    id: "paper",
    name: "Paper texture",
    theme: {
      ...base,
      preset: "paper",
      primary_color: "#92400e",
      font: "serif",
      background: { kind: "texture", value: "#faf6ef" },
      block_border_style: "solid",
      block_radius: 8,
    },
  },
  {
    id: "dots",
    name: "Dot pattern",
    theme: {
      ...base,
      preset: "dots",
      primary_color: "#6d28d9",
      background: { kind: "pattern", value: "#f5f3ff" },
    },
  },
  {
    id: "holiday-evergreen",
    name: "Holiday: Evergreen",
    theme: {
      ...base,
      preset: "holiday-evergreen",
      primary_color: "#166534",
      background: { kind: "gradient", value: "#fef2f2", value2: "#dcfce7" },
      font: "serif",
    },
  },
  {
    id: "holiday-noel",
    name: "Holiday: Noel red",
    theme: {
      ...base,
      preset: "holiday-noel",
      primary_color: "#b91c1c",
      background: { kind: "solid", value: "#fff7ed" },
      font: "serif",
    },
  },
  {
    id: "holiday-halloween",
    name: "Holiday: Halloween",
    theme: {
      ...base,
      preset: "holiday-halloween",
      primary_color: "#ea580c",
      background: { kind: "solid", value: "#1c1410" },
      block_border_style: "solid",
    },
  },
  {
    id: "holiday-pastel",
    name: "Holiday: Spring pastel",
    theme: {
      ...base,
      preset: "holiday-pastel",
      primary_color: "#db2777",
      background: { kind: "gradient", value: "#fdf2f8", value2: "#ecfdf5" },
      font: "rounded",
    },
  },
  {
    id: "manifest",
    name: "Manifest (signature)",
    theme: {
      ...base,
      preset: "manifest",
      primary_color: "#E85D1F",
      font: "manifest",
      background: { kind: "solid", value: "#FFF6E8" },
      block_border_style: "solid",
      block_radius: 12,
      signature: "manifest",
    },
  },
];

export const FONT_STACKS: Record<string, string> = {
  sans: "system-ui, -apple-system, 'Segoe UI', sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  rounded: "'Trebuchet MS', 'Segoe UI', system-ui, sans-serif",
  mono: "ui-monospace, 'SF Mono', Menlo, monospace",
  // Manifest signature theme: Nunito body (Fraunces handles display text).
  manifest: "var(--font-nunito), 'Nunito', 'Trebuchet MS', system-ui, sans-serif",
  display: "var(--font-fraunces), 'Fraunces', Georgia, serif",
};

/** CSS background for the public page, from the theme's background setting. */
export function backgroundCss(theme: FormTheme): string {
  const bg = theme.background;
  switch (bg.kind) {
    case "gradient":
      return `linear-gradient(160deg, ${bg.value}, ${bg.value2 ?? bg.value})`;
    case "pattern":
      return `radial-gradient(circle, rgba(0,0,0,0.08) 1.5px, transparent 1.5px) 0 0 / 22px 22px, ${bg.value}`;
    case "texture":
      return `repeating-linear-gradient(0deg, rgba(0,0,0,0.025) 0 2px, transparent 2px 4px), ${bg.value}`;
    case "image":
      // Full-bleed cover photo behind the form card (value is the image URL).
      return `url("${normalizePublicImageUrl(bg.value).replace(/"/g, "%22")}") center / cover no-repeat fixed, #181410`;
    default:
      return bg.value;
  }
}

export function isDarkBackground(theme: FormTheme): boolean {
  // Image backgrounds count as dark: a photo sits behind the floating card,
  // so any page-level text outside the card needs the light treatment.
  return (
    theme.preset === "midnight" ||
    theme.preset === "holiday-halloween" ||
    theme.background.kind === "image"
  );
}

/**
 * The color scheme the public page declares for this theme (Vial-N-Go
 * fix round 2, 2026-12-18). The public renderers carry no dark variant
 * of their own: page background, card surfaces, and text all come from
 * the seller's theme. But nothing declared a color scheme, so a
 * browser with an OS dark mode and an algorithmic "darken web content"
 * mode (Chrome/WebView auto-dark) rewrote the seller's light palette
 * anyway: Vial-N-Go's cream page and white cards rendered near-black
 * with white text on a phone in dark mode, photos and the saturated
 * primary button untouched, which is the auto-dark fingerprint.
 * Declaring the theme's own scheme on the page root opts the form out
 * of that rewriting: a light theme declares "light" and renders as the
 * seller picked it under BOTH OS schemes; an intrinsically dark theme
 * (midnight, halloween, image background) declares "dark" so native
 * controls and scrollbars match it. Scoped to the public form root
 * (PublicShell); the rest of the app keeps the UA default.
 */
export function colorSchemeForTheme(theme: FormTheme): "light" | "dark" {
  return isDarkBackground(theme) ? "dark" : "light";
}

/**
 * Inline color overrides for block/product cards, from the seller's
 * EXPLICIT theme colors. The card class hardcodes bg-white /
 * text-neutral-900, which silently discarded a seller-set surface
 * color everywhere except the image-background floating card; an
 * inline style wins over the class, so a set surface_color /
 * text_color now drives the cards too. Unset fields contribute
 * nothing, so unthemed cards render exactly as before.
 */
export function explicitCardColors(theme: FormTheme): CSSProperties {
  const css: CSSProperties = {};
  if (theme.surface_color) css.backgroundColor = theme.surface_color;
  if (theme.text_color) css.color = theme.text_color;
  return css;
}

// ---------------------------------------------------------------------
// Manifest: the signature design system (see DESIGN.md at project root).
// "The loading dock, printed like a poster, organized like a card binder."
// ---------------------------------------------------------------------

export const MANIFEST = {
  ink: "#12263A", // deep dock navy: borders, text, hard shadows
  paper: "#FFF6E8", // warm cream: page + card surface
  safety: "#E85D1F", // safety orange: primary action
  gold: "#C9932B", // stamp gold: sale stamps, title rule
  signal: "#2E9E5B", // signal green: in stock / minimum met / load fill
  sky: "#DCEFFF", // sky wash: card art panel
  danger: "#C22F2F", // last call red
} as const;

/**
 * True when the theme carries the Manifest signature. The preset id is
 * accepted as a fallback so a form that saved the preset before the
 * `signature` field existed still gets the treatments.
 */
export function isManifestTheme(theme: FormTheme): boolean {
  return theme.signature === "manifest" || theme.preset === "manifest";
}

/** Card chrome for Manifest blocks/cards: 2px ink border + hard offset shadow. */
export const MANIFEST_CARD_STYLE: CSSProperties = {
  backgroundColor: MANIFEST.paper,
  border: `2px solid ${MANIFEST.ink}`,
  borderRadius: 12,
  boxShadow: `4px 4px 0 ${MANIFEST.ink}`,
};
