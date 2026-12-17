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
];

export const FONT_STACKS: Record<string, string> = {
  sans: "system-ui, -apple-system, 'Segoe UI', sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  rounded: "'Trebuchet MS', 'Segoe UI', system-ui, sans-serif",
  mono: "ui-monospace, 'SF Mono', Menlo, monospace",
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
    default:
      return bg.value;
  }
}

export function isDarkBackground(theme: FormTheme): boolean {
  return theme.preset === "midnight" || theme.preset === "holiday-halloween";
}
