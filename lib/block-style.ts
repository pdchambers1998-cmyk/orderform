import type { CSSProperties } from "react";
import type { BlockStyle } from "@/lib/types";

/**
 * Shared STYLE panel support (P1-9 tranche 1; BACKEND-PARITY.md item 9,
 * audit §3). The font inventory is the audit's, verbatim: a dropdown in
 * groups (Sans / Serif / Display / Handwriting / Monospace), each font
 * served by next/font/google in app/layout.tsx under the CSS variable
 * named here. "Georgia" is the one web-safe entry: it needs no download
 * and its stack is the classic Georgia serif stack.
 *
 * blockStyleCss() is the ONLY conversion from a stored BlockStyle to
 * rendered CSS, used by every renderer (group-buy, storefront checkout,
 * preview through the same components) so a styled block looks identical
 * everywhere. It is defensive by design: unknown fonts, out-of-range
 * numbers, and malformed colors are dropped or clamped, and an absent or
 * empty style converts to {} so unstyled blocks render exactly as they
 * did before the STYLE panel existed.
 */

export interface StyleFont {
  /** Display name; also the stored BlockStyle.font value. */
  name: string;
  /** CSS font-family stack, next/font variable first. */
  stack: string;
}

export interface StyleFontGroup {
  group: string;
  fonts: StyleFont[];
}

const stack = (varName: string, name: string, generic: string) =>
  `var(${varName}), '${name}', ${generic}`;

export const STYLE_FONT_GROUPS: StyleFontGroup[] = [
  {
    group: "Sans",
    fonts: [
      { name: "Inter", stack: stack("--font-style-inter", "Inter", "sans-serif") },
      { name: "Roboto", stack: stack("--font-style-roboto", "Roboto", "sans-serif") },
      { name: "Open Sans", stack: stack("--font-style-open-sans", "Open Sans", "sans-serif") },
      { name: "Lato", stack: stack("--font-style-lato", "Lato", "sans-serif") },
      { name: "Poppins", stack: stack("--font-style-poppins", "Poppins", "sans-serif") },
      { name: "Montserrat", stack: stack("--font-style-montserrat", "Montserrat", "sans-serif") },
      // Nunito predates the STYLE panel: it is the Manifest body font and
      // layout.tsx already serves it as --font-nunito.
      { name: "Nunito", stack: "var(--font-nunito), 'Nunito', sans-serif" },
      { name: "Raleway", stack: stack("--font-style-raleway", "Raleway", "sans-serif") },
      { name: "Source Sans 3", stack: stack("--font-style-source-sans-3", "Source Sans 3", "sans-serif") },
      { name: "DM Sans", stack: stack("--font-style-dm-sans", "DM Sans", "sans-serif") },
      { name: "Quicksand", stack: stack("--font-style-quicksand", "Quicksand", "sans-serif") },
      { name: "Rubik", stack: stack("--font-style-rubik", "Rubik", "sans-serif") },
    ],
  },
  {
    group: "Serif",
    fonts: [
      { name: "Playfair Display", stack: stack("--font-style-playfair-display", "Playfair Display", "serif") },
      { name: "Merriweather", stack: stack("--font-style-merriweather", "Merriweather", "serif") },
      { name: "Lora", stack: stack("--font-style-lora", "Lora", "serif") },
      { name: "Georgia", stack: "Georgia, 'Times New Roman', Times, serif" },
      { name: "PT Serif", stack: stack("--font-style-pt-serif", "PT Serif", "serif") },
      { name: "Crimson Pro", stack: stack("--font-style-crimson-pro", "Crimson Pro", "serif") },
      { name: "EB Garamond", stack: stack("--font-style-eb-garamond", "EB Garamond", "serif") },
    ],
  },
  {
    group: "Display",
    fonts: [
      { name: "Bebas Neue", stack: stack("--font-style-bebas-neue", "Bebas Neue", "sans-serif") },
      { name: "Oswald", stack: stack("--font-style-oswald", "Oswald", "sans-serif") },
      { name: "Abril Fatface", stack: stack("--font-style-abril-fatface", "Abril Fatface", "serif") },
    ],
  },
  {
    group: "Handwriting",
    fonts: [
      { name: "Pacifico", stack: stack("--font-style-pacifico", "Pacifico", "cursive") },
      { name: "Dancing Script", stack: stack("--font-style-dancing-script", "Dancing Script", "cursive") },
      { name: "Caveat", stack: stack("--font-style-caveat", "Caveat", "cursive") },
      { name: "Sacramento", stack: stack("--font-style-sacramento", "Sacramento", "cursive") },
    ],
  },
  {
    group: "Monospace",
    fonts: [
      { name: "JetBrains Mono", stack: stack("--font-style-jetbrains-mono", "JetBrains Mono", "monospace") },
      { name: "Fira Code", stack: stack("--font-style-fira-code", "Fira Code", "monospace") },
    ],
  },
];

const FONT_STACKS = new Map<string, string>(
  STYLE_FONT_GROUPS.flatMap((g) => g.fonts.map((f) => [f.name, f.stack] as const)),
);

/** The CSS stack for a stored font name, or null when the name is unknown. */
export function styleFontStack(name: string | undefined | null): string | null {
  if (!name) return null;
  return FONT_STACKS.get(name) ?? null;
}

export function isKnownStyleFont(name: string | undefined | null): boolean {
  return styleFontStack(name) != null;
}

const HEX_COLOR = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function finite(n: number | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/**
 * Convert a stored block style to inline CSS. Only properties the seller
 * actually set appear in the result; everything else inherits, which is
 * what keeps unstyled blocks pixel-identical to before.
 */
export function blockStyleCss(style: BlockStyle | null | undefined): CSSProperties {
  if (!style) return {};
  const css: CSSProperties = {};
  const fontStack = styleFontStack(style.font);
  if (fontStack) css.fontFamily = fontStack;
  if (finite(style.font_size)) css.fontSize = clamp(Math.round(style.font_size), 10, 64);
  if (style.bold) css.fontWeight = 700;
  if (style.align === "left" || style.align === "center" || style.align === "right") {
    css.textAlign = style.align;
  }
  if (finite(style.letter_spacing)) {
    css.letterSpacing = `${clamp(style.letter_spacing, -5, 40)}px`;
  }
  if (finite(style.line_height)) css.lineHeight = clamp(style.line_height, 0.8, 3);
  if (style.color && HEX_COLOR.test(style.color)) css.color = style.color;
  if (style.background && HEX_COLOR.test(style.background)) {
    css.backgroundColor = style.background;
  }
  switch (style.decoration) {
    case "underline":
      css.textDecoration = "underline";
      break;
    case "strikethrough":
      css.textDecoration = "line-through";
      break;
    case "italic":
      css.fontStyle = "italic";
      break;
    default:
      break; // "none" / absent: no decoration property at all
  }
  if (finite(style.opacity)) css.opacity = clamp(style.opacity, 0, 100) / 100;
  return css;
}

/** True when the style sets at least one property (builder "is styled" checks). */
export function hasBlockStyle(style: BlockStyle | null | undefined): boolean {
  return Object.keys(blockStyleCss(style)).length > 0;
}
