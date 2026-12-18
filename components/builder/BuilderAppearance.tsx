"use client";

import { useEffect, useState } from "react";
import { StyleEditor, inputCls, labelCls } from "@/components/builder-editors";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { THEME_PRESETS } from "@/lib/themes";
import {
  productLayout,
  uid,
  type Block,
  type FormSettings,
  type FormTheme,
  type ProductDisplaySettings,
} from "@/lib/types";

/**
 * The APPEARANCE tab (reference §6): Quick design / Background /
 * Components / Selected block / Saved designs, driving the existing
 * theme + settings system. Every control writes a field the public
 * shell or renderers actually read; where the reference has a control
 * our design system has no equivalent for (a separate free-shipping
 * message), the tab says so instead of faking it (see
 * BUILDER-REBUILD-NOTES.md). (Per-breakpoint column counts from the
 * reference are a single store-grid columns setting here.)
 */
/**
 * A color control with BOTH the native well and a hex text field
 * (launch-test fix #14): sellers think in hex values from their brand
 * palette, and the well alone gave them no way to enter an exact one.
 * The text field accepts #RRGGBB (the # is optional) and applies on
 * every valid keystroke; an invalid draft simply waits for more input
 * and reverts on blur.
 */
function ColorField({
  label,
  value,
  onChange,
  onAuto,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onAuto?: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className={labelCls}>
      {label}
      <span className="mt-1 flex items-center gap-2">
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000"}
          onChange={(e) => {
            setDraft(null);
            onChange(e.target.value);
          }}
          className="h-10 w-14 shrink-0 rounded-lg border border-neutral-300 bg-white px-1 py-1"
        />
        <input
          value={draft ?? value}
          onFocus={() => setDraft(value)}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            const m = raw.trim().match(/^#?([0-9a-fA-F]{6})$/);
            if (m) onChange(`#${m[1].toLowerCase()}`);
          }}
          onBlur={() => setDraft(null)}
          className={`${inputCls} min-w-0 flex-1 font-mono`}
          placeholder="#0F766E"
          aria-label={`${label} hex value`}
          spellCheck={false}
        />
        {onAuto && (
          <button
            type="button"
            onClick={onAuto}
            className="shrink-0 text-xs font-medium text-neutral-500 underline"
          >
            Auto
          </button>
        )}
      </span>
    </label>
  );
}

export default function BuilderAppearance({
  theme,
  setTheme,
  settings,
  setSettings,
  userId,
  onError,
  selectedBlock,
  updateBlock,
}: {
  theme: FormTheme;
  setTheme: (t: FormTheme) => void;
  settings: FormSettings;
  setSettings: (s: FormSettings) => void;
  userId: string;
  onError: (msg: string) => void;
  selectedBlock: Block | null;
  updateBlock: (id: string, patch: Partial<Block>) => void;
}) {
  const [sub, setSub] = useState<"quick" | "background" | "components" | "selected" | "saved">("quick");
  const update = (patch: Partial<FormTheme>) => setTheme({ ...theme, ...patch });
  const setDisplay = (patch: Partial<ProductDisplaySettings>) =>
    setSettings({ ...settings, product_display: { ...settings.product_display, ...patch } });

  async function uploadThemeImage(file: File, apply: (url: string) => void) {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const path = `${userId}/theme/${uid()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { error } = await supabase.storage.from("product-images").upload(path, file);
    if (error) {
      onError(`Image upload failed: ${error.message}`);
      return;
    }
    const { data } = supabase.storage.from("product-images").getPublicUrl(path);
    apply(data.publicUrl);
  }

  const uploadBtn = (apply: (url: string) => void) => (
    <label className="mt-2 inline-block cursor-pointer rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50">
      Upload image
      <input
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void uploadThemeImage(f, apply);
          e.target.value = "";
        }}
      />
    </label>
  );

  const groups: { label: string; ids: (p: (typeof THEME_PRESETS)[number]) => boolean }[] = [
    { label: "Core", ids: (p) => !p.id.startsWith("holiday") && p.id !== "manifest" },
    { label: "Holiday", ids: (p) => p.id.startsWith("holiday") },
    { label: "Signature", ids: (p) => p.id === "manifest" },
  ];

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      <div className="rounded-xl bg-white p-3 shadow-sm">
        {(
          [
            ["quick", "Quick design"],
            ["background", "Background"],
            ["components", "Components"],
            ["selected", "Selected block"],
            ["saved", "Saved designs"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSub(key)}
            className={`block w-full rounded-lg px-3 py-2 text-left text-sm font-medium ${
              sub === key ? "bg-neutral-900 text-white" : "hover:bg-neutral-100"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-xl bg-white p-5 shadow-sm">
        {sub === "quick" && (
          <div className="space-y-6">
            {groups.map((g) => (
              <div key={g.label}>
                <p className={labelCls}>{g.label} themes</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {THEME_PRESETS.filter(g.ids).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setTheme({ ...preset.theme })}
                      className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
                        theme.preset === preset.id
                          ? "border-neutral-900 bg-neutral-900 text-white"
                          : "border-neutral-300 hover:bg-neutral-100"
                      }`}
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="grid gap-4 sm:grid-cols-3">
              <ColorField
                label="Brand color"
                value={theme.primary_color}
                onChange={(v) => update({ primary_color: v })}
              />
              <ColorField
                label="Text color"
                value={theme.text_color ?? "#171717"}
                onChange={(v) => update({ text_color: v })}
                onAuto={theme.text_color ? () => update({ text_color: undefined }) : undefined}
              />
              <ColorField
                label="Surface color (floating card)"
                value={theme.surface_color ?? "#ffffff"}
                onChange={(v) => update({ surface_color: v })}
                onAuto={theme.surface_color ? () => update({ surface_color: undefined }) : undefined}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={labelCls}>
                Font
                <select value={theme.font} onChange={(e) => update({ font: e.target.value })} className={inputCls}>
                  <option value="sans">Sans</option>
                  <option value="serif">Serif</option>
                  <option value="rounded">Rounded</option>
                  <option value="mono">Mono</option>
                </select>
              </label>
              <div>
                <span className={labelCls}>Banner image (theme header)</span>
                <input
                  value={theme.header_image_url ?? ""}
                  onChange={(e) => update({ header_image_url: e.target.value })}
                  className={inputCls}
                  placeholder="https://..."
                />
                {uploadBtn((url) => update({ header_image_url: url }))}
              </div>
            </div>
            <div>
              <p className={labelCls}>Product layout</p>
              <div className="mt-2 flex gap-2">
                {(
                  [
                    ["list", "List (order sheet)"],
                    ["store", "Store"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        product_layout: v,
                        mode: v === "store" ? "storefront" : "group_buy",
                      })
                    }
                    className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                      productLayout({ settings }) === v
                        ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                        : "border-neutral-300 hover:bg-neutral-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className={labelCls}>Store catalog layout</p>
              <div className="mt-2 flex gap-2">
                {(
                  [
                    ["stacked", "Stacked list"],
                    ["grid", "Grid"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setSettings({ ...settings, store_layout: v })}
                    className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                      (settings.store_layout ?? "stacked") === v
                        ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                        : "border-neutral-300 hover:bg-neutral-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-neutral-500">Applies when the product layout is Store.</p>
            </div>
            <div>
              <p className={labelCls}>Store grid columns</p>
              <div className="mt-2 flex gap-2">
                {(
                  [
                    [null, "Default"],
                    [1, "1"],
                    [2, "2"],
                    [3, "3"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setDisplay({ columns: v })}
                    className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                      (settings.product_display?.columns ?? null) === v
                        ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                        : "border-neutral-300 hover:bg-neutral-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-neutral-500">
                How many product columns the store grid shows. Default follows the
                responsive layout (2, then 3 on wide screens).
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={labelCls}>
                Product image size
                <select
                  value={settings.product_display?.image_size ?? ""}
                  onChange={(e) =>
                    setDisplay({
                      image_size:
                        e.target.value === ""
                          ? null
                          : (e.target.value as NonNullable<ProductDisplaySettings["image_size"]>),
                    })
                  }
                  className={inputCls}
                >
                  <option value="">Default</option>
                  <option value="small">Small 120</option>
                  <option value="medium">Medium 200</option>
                  <option value="large">Large 320</option>
                  <option value="square">Square 1:1</option>
                  <option value="original">Original</option>
                </select>
              </label>
              <label className={labelCls}>
                Form width (px, list layout)
                <input
                  type="number"
                  min="320"
                  max="1200"
                  value={theme.form_width ?? ""}
                  onChange={(e) =>
                    update({ form_width: e.target.value === "" ? undefined : Number(e.target.value) })
                  }
                  className={inputCls}
                  placeholder="576"
                />
              </label>
              <label className={labelCls}>
                Section spacing (px)
                <input
                  type="number"
                  min="0"
                  max="64"
                  value={theme.section_spacing ?? ""}
                  onChange={(e) =>
                    update({ section_spacing: e.target.value === "" ? undefined : Number(e.target.value) })
                  }
                  className={inputCls}
                  placeholder="20"
                />
              </label>
            </div>
            <div className="grid gap-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={settings.product_display?.show_tags !== false}
                  onChange={(e) => setDisplay({ show_tags: e.target.checked })}
                  className="h-4 w-4"
                />
                Show product tags
              </label>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={Boolean(settings.hide_sold_out)}
                  onChange={(e) => setSettings({ ...settings, hide_sold_out: e.target.checked })}
                  className="h-4 w-4"
                />
                Hide sold out products
              </label>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={Boolean(settings.cover_step)}
                  onChange={(e) => setSettings({ ...settings, cover_step: e.target.checked })}
                  className="h-4 w-4"
                />
                Two-step form (cover step, list layout)
              </label>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={theme.powered_by}
                  onChange={(e) => update({ powered_by: e.target.checked })}
                  className="h-4 w-4"
                />
                Show &quot;Powered by BoothForm&quot;
              </label>
            </div>
            <p className="text-xs text-neutral-500">
              Free shipping is its own toggle in the Products panel &gt; Sales tab (it
              does not need a form-wide sale running).
            </p>
          </div>
        )}

        {sub === "background" && (
          <div className="space-y-5">
            <label className={labelCls}>
              Page background
              <select
                value={theme.background.kind}
                onChange={(e) =>
                  update({ background: { ...theme.background, kind: e.target.value as FormTheme["background"]["kind"] } })
                }
                className={inputCls}
              >
                <option value="solid">Solid color</option>
                <option value="gradient">Gradient</option>
                <option value="pattern">Dot pattern</option>
                <option value="texture">Texture</option>
                <option value="image">Image (full-bleed)</option>
              </select>
            </label>
            {theme.background.kind === "image" ? (
              <>
                <div>
                  <span className={labelCls}>Background image URL</span>
                  <input
                    value={theme.background.value}
                    onChange={(e) => update({ background: { ...theme.background, value: e.target.value } })}
                    className={inputCls}
                    placeholder="https://..."
                  />
                  {uploadBtn((url) => update({ background: { ...theme.background, value: url } }))}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <ColorField
                    label="Overlay color"
                    value={theme.bg_overlay_color ?? "#ffffff"}
                    onChange={(v) => update({ bg_overlay_color: v })}
                  />
                  <label className={labelCls}>
                    Overlay strength ({theme.bg_overlay_opacity ?? 0}%)
                    <input type="range" min="0" max="100" value={theme.bg_overlay_opacity ?? 0} onChange={(e) => update({ bg_overlay_opacity: Number(e.target.value) })} className="mt-2 w-full" />
                  </label>
                  <label className={labelCls}>
                    Background blur ({theme.bg_blur ?? 0}px)
                    <input type="range" min="0" max="20" value={theme.bg_blur ?? 0} onChange={(e) => update({ bg_blur: Number(e.target.value) })} className="mt-2 w-full" />
                  </label>
                  <label className={labelCls}>
                    Image opacity ({theme.bg_image_opacity ?? 100}%)
                    <input type="range" min="0" max="100" value={theme.bg_image_opacity ?? 100} onChange={(e) => update({ bg_image_opacity: Number(e.target.value) })} className="mt-2 w-full" />
                  </label>
                </div>
                <p className="text-xs text-neutral-500">
                  Treatments apply to image backgrounds: the photo becomes a treated layer
                  behind the floating form card.
                </p>
              </>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <ColorField
                  label="Background color"
                  value={theme.background.value || "#ffffff"}
                  onChange={(v) => update({ background: { ...theme.background, value: v } })}
                />
                {theme.background.kind === "gradient" && (
                  <ColorField
                    label="Gradient end color"
                    value={theme.background.value2 || "#ffffff"}
                    onChange={(v) => update({ background: { ...theme.background, value2: v } })}
                  />
                )}
              </div>
            )}
          </div>
        )}

        {sub === "components" && (
          <div className="space-y-6">
            <div>
              <p className="font-semibold">Buttons</p>
              <p className="mt-1 text-sm text-neutral-500">
                Buttons use the brand color and the theme font.
              </p>
              <div className="mt-3 max-w-xs">
                <ColorField
                  label="Button / brand color"
                  value={theme.primary_color}
                  onChange={(v) => update({ primary_color: v })}
                />
              </div>
            </div>
            <div>
              <p className="font-semibold">Product Cards &amp; Input Fields</p>
              <p className="mt-1 text-sm text-neutral-500">
                Cards and inputs share the corner radius and border style.
              </p>
              <div className="mt-3 grid max-w-md gap-4 sm:grid-cols-2">
                <label className={labelCls}>
                  Card corners (px)
                  <input type="number" min="0" max="32" value={theme.block_radius} onChange={(e) => update({ block_radius: Number(e.target.value) })} className={inputCls} />
                </label>
                <label className={labelCls}>
                  Border style
                  <select value={theme.block_border_style} onChange={(e) => update({ block_border_style: e.target.value as FormTheme["block_border_style"] })} className={inputCls}>
                    <option value="solid">Solid</option>
                    <option value="dashed">Dashed</option>
                    <option value="none">None</option>
                  </select>
                </label>
              </div>
            </div>
            <div>
              <p className="font-semibold">Cart Summary</p>
              <p className="mt-1 text-sm text-neutral-500">
                The order summary uses the surface and text colors from Quick design; it has
                no separate component colors in our design system.
              </p>
            </div>
          </div>
        )}

        {sub === "selected" && (
          <div>
            {selectedBlock ? (
              <>
                <p className="text-sm text-neutral-500">
                  Style overrides for the selected block only. The same panel sits at the
                  bottom of the block&apos;s Build properties.
                </p>
                <div className="mt-3">
                  <StyleEditor block={selectedBlock} update={updateBlock} />
                </div>
              </>
            ) : (
              <p className="text-sm text-neutral-500">
                Select a block in the Build tab and its style overrides appear here.
              </p>
            )}
          </div>
        )}

        {sub === "saved" && (
          <SavedDesigns
            theme={theme}
            settings={settings}
            apply={(t, s) => {
              setTheme(t);
              setSettings(s);
            }}
          />
        )}
      </div>
    </div>
  );
}

interface SavedDesign {
  name: string;
  theme: FormTheme;
  settings: Pick<FormSettings, "product_display" | "product_layout" | "store_layout">;
}

const DESIGNS_KEY = "boothform-saved-designs";

function SavedDesigns({
  theme,
  settings,
  apply,
}: {
  theme: FormTheme;
  settings: FormSettings;
  apply: (theme: FormTheme, settings: FormSettings) => void;
}) {
  const [designs, setDesigns] = useState<SavedDesign[]>([]);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DESIGNS_KEY);
      if (raw) setDesigns(JSON.parse(raw) as SavedDesign[]);
    } catch {
      setDesigns([]);
    }
  }, []);

  function persist(next: SavedDesign[]) {
    setDesigns(next);
    try {
      window.localStorage.setItem(DESIGNS_KEY, JSON.stringify(next));
    } catch {
      // storage full/blocked: the in-memory list still works this session
    }
  }

  function snapshot(designName: string): SavedDesign {
    return {
      name: designName,
      theme,
      settings: {
        product_display: settings.product_display,
        product_layout: settings.product_layout,
        store_layout: settings.store_layout,
      },
    };
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(snapshot("Exported design"), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "boothform-design.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function importJson(file: File) {
    void file.text().then((text) => {
      try {
        const parsed = JSON.parse(text) as SavedDesign;
        if (!parsed || typeof parsed !== "object" || !parsed.theme) throw new Error("shape");
        apply(
          { ...theme, ...parsed.theme },
          { ...settings, ...(parsed.settings ?? {}) },
        );
        setMsg(`Imported design "${parsed.name || "unnamed"}". Save changes to keep it.`);
      } catch {
        setMsg("That file is not a BoothForm design JSON.");
      }
    });
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="font-semibold">Save the current design</p>
        <p className="mt-1 text-sm text-neutral-500">
          Designs (theme + product display/layout settings) are stored in this browser and
          can be applied to any booth you edit here.
        </p>
        <div className="mt-3 flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Design name"
            className={`${inputCls} max-w-xs`}
          />
          <button
            type="button"
            disabled={!name.trim()}
            onClick={() => {
              persist([...designs.filter((d) => d.name !== name.trim()), snapshot(name.trim())]);
              setName("");
              setMsg("Design saved.");
            }}
            className="shrink-0 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            Save design
          </button>
        </div>
      </div>
      {designs.length > 0 && (
        <ul className="divide-y divide-neutral-100">
          {designs.map((d) => (
            <li key={d.name} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{d.name}</span>
              <button
                type="button"
                onClick={() => {
                  apply({ ...theme, ...d.theme }, { ...settings, ...d.settings });
                  setMsg(`Applied "${d.name}". Save changes to keep it.`);
                }}
                className="text-sm font-medium text-emerald-700 underline"
              >
                Apply
              </button>
              <button
                type="button"
                onClick={() => persist(designs.filter((x) => x.name !== d.name))}
                className="text-sm font-medium text-red-600"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2 border-t border-neutral-100 pt-4">
        <button type="button" onClick={exportJson} className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50">
          Export design JSON
        </button>
        <label className="cursor-pointer rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50">
          Import design JSON
          <input
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importJson(f);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {msg && <p className="text-sm text-neutral-600">{msg}</p>}
    </div>
  );
}
