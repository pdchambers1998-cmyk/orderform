"use client";

import {
  addressFieldRequired,
  customerInfoConfig,
  type AddressFieldKey,
} from "@/lib/builder-model";
import { countdownTargetMs } from "@/lib/countdown";
import {
  AgreementSection,
  CountdownBlock,
  DividerSection,
  HeadingSection,
  HyperlinkSection,
  ImageSection,
  SectionHeader,
  US_STATES,
} from "@/components/form-ui";
import {
  DEFAULT_USERNAME_LABEL,
  formatMoney,
  type Block,
  type FormSettings,
} from "@/lib/types";
import type { ProductDraft, ShippingDraft } from "@/components/builder-editors";

/**
 * The live preview inside a builder canvas card (reference §3): the
 * actual form fields, inert. Where a form-ui renderer exists in a
 * presentational shape (heading, hyperlink, divider, image, section,
 * agreement, countdown) it is reused directly; the singleton sections
 * and field blocks get faithful disabled stand-ins driven by the same
 * config helpers the public renderers use, so what the seller sees on
 * the canvas is what the buyer gets.
 */
export interface PreviewCtx {
  formTitle: string;
  formDescription: string;
  products: ProductDraft[];
  shipping: ShippingDraft[];
  settings: FormSettings;
  notesPlacement: "customer_info" | "address" | "none";
}

const inputCls =
  "mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm disabled:bg-neutral-50 disabled:text-neutral-500";
const labelCls = "block text-sm font-medium text-neutral-800";

function InertField({
  label,
  children,
  required,
}: {
  label: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label className={labelCls}>
      {label}
      {required && <span className="text-red-600"> *</span>}
      {children}
    </label>
  );
}

export default function BlockPreview({
  block,
  ctx,
  grouped = false,
}: {
  block: Block;
  ctx: PreviewCtx;
  grouped?: boolean;
}) {
  const { settings } = ctx;
  switch (block.type) {
    case "form_header": {
      const sizeCls =
        block.header_size === "small"
          ? "text-lg"
          : block.header_size === "large"
            ? "text-3xl"
            : "text-2xl";
      const align =
        block.header_align === "center"
          ? "text-center"
          : block.header_align === "right"
            ? "text-right"
            : "";
      return (
        <div className={align}>
          {block.image_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={block.image_url} alt="" className="mb-3 w-full rounded-xl object-cover" />
          )}
          {block.show_logo && block.logo_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={block.logo_url}
              alt=""
              className={`mb-2 h-10 w-auto ${block.header_align === "center" ? "mx-auto" : block.header_align === "right" ? "ml-auto" : ""}`}
            />
          )}
          <p className={`${sizeCls} font-bold tracking-tight`}>
            {block.heading || ctx.formTitle || "Your booth title"}
          </p>
          {(block.subheading || ctx.formDescription) && (
            <p className="mt-1 whitespace-pre-wrap text-sm opacity-80">
              {block.subheading || ctx.formDescription}
            </p>
          )}
        </div>
      );
    }
    case "products": {
      const shown = ctx.products.slice(0, 3);
      return (
        <div>
          <p className="text-sm font-semibold">
            {block.label || "Products"} — {ctx.products.length} item{ctx.products.length === 1 ? "" : "s"}
          </p>
          <div className="mt-2 space-y-2">
            {shown.map((p, i) => (
              <div
                key={p.id ?? i}
                className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 px-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate font-medium">{p.name || "Untitled product"}</span>
                <span className="shrink-0 text-neutral-600">{formatMoney(Math.max(0, p.price_cents))}</span>
              </div>
            ))}
            {ctx.products.length > 3 && (
              <p className="text-xs text-neutral-500">+ {ctx.products.length - 3} more products</p>
            )}
            {ctx.products.length === 0 && (
              <p className="text-sm text-neutral-500">No products yet. Add them in the Products panel.</p>
            )}
          </div>
        </div>
      );
    }
    case "moq_progress": {
      const moq = settings.moq ?? 0;
      // Launch-test fix #8: with no MOQ set there is no "0 / 0" dead
      // bar - the preview explains where the block's public content
      // comes from (per-product Sold goals) instead.
      if (moq <= 0) {
        const goalProducts = ctx.products.filter(
          (p) => p.sold_goal != null && p.sold_goal > 0 && (p.name ?? "").trim(),
        );
        return (
          <div>
            <p className="text-sm font-medium">{block.heading || "Group Buy Progress"}</p>
            <p className="mt-2 text-xs text-neutral-500">
              {block.text ||
                (goalProducts.length > 0
                  ? `No minimum order. On the public page this section lists each Sold goal product's progress (${goalProducts.map((p) => `${p.name} - goal ${p.sold_goal}`).join(", ")}).`
                  : "No minimum order, and no products have a Sold goal yet. Set a minimum order in this panel, or turn on Sold goal for a product, and buyers see its progress here.")}
            </p>
          </div>
        );
      }
      return (
        <div>
          <div className="flex justify-between text-sm font-medium">
            <span>{block.heading || `Minimum order: ${moq} items`}</span>
            <span>0 / {moq}</span>
          </div>
          <div className="mt-2 h-3 overflow-hidden rounded-full bg-neutral-200">
            <div className="h-full w-0 rounded-full bg-emerald-600" />
          </div>
          <p className="mt-2 text-xs text-neutral-500">
            {block.text || `Add ${moq} more items to order.`}
          </p>
        </div>
      );
    }
    case "customer_info": {
      const cfg = customerInfoConfig(block);
      const star = cfg.required;
      return (
        <div className="space-y-3">
          {!grouped && <p className="font-semibold">{block.heading || "Your details"}</p>}
          {cfg.showFullName && (
            <div className="grid gap-3 sm:grid-cols-2">
              <InertField label="First name" required={star}>
                <input disabled className={inputCls} placeholder="First name" />
              </InertField>
              <InertField label="Last name" required={star}>
                <input disabled className={inputCls} placeholder="Last name" />
              </InertField>
            </div>
          )}
          {cfg.showDisplayName && (
            <InertField label="Display name (optional)">
              <input disabled className={inputCls} placeholder="The name shown on your order" />
            </InertField>
          )}
          {cfg.showEmail && (
            <InertField label="Contact (Telegram handle, email, or phone)" required={star}>
              <input disabled className={inputCls} placeholder="@yourhandle" />
            </InertField>
          )}
          {cfg.showEmail && cfg.confirmEmail && (
            <InertField label="Confirm email" required={star}>
              <input disabled className={inputCls} placeholder="Repeat your email" />
            </InertField>
          )}
          {cfg.showUsername && (
            <InertField label={block.username_label || DEFAULT_USERNAME_LABEL} required={star}>
              <input disabled className={inputCls} placeholder="@username" />
            </InertField>
          )}
          {ctx.notesPlacement === "customer_info" && (
            <InertField label="Notes (optional)">
              <textarea disabled rows={2} className={inputCls} />
            </InertField>
          )}
        </div>
      );
    }
    case "address": {
      const fields: { key: AddressFieldKey; label: string }[] = [
        { key: "name", label: "Full name" },
        { key: "line1", label: "Street address" },
        { key: "line2", label: "Apt / suite (optional)" },
        { key: "city", label: "City" },
        { key: "state", label: "State / region" },
        { key: "postal", label: "ZIP / postal code" },
        { key: "country", label: "Country" },
      ];
      return (
        <div className="space-y-3">
          {!grouped && <p className="font-semibold">Shipping address</p>}
          {ctx.shipping.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">
                Shipping method{" "}
                {settings.shipping_required !== false && <span className="text-red-600">*</span>}
              </p>
              {ctx.shipping.map((s, i) => (
                <div
                  key={s.id ?? i}
                  className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 px-3 py-2 text-sm"
                >
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 rounded-full border border-neutral-400" />
                    <span className="font-medium">{s.name || "Shipping option"}</span>
                  </span>
                  <span>{s.price_cents === 0 ? "Free" : formatMoney(s.price_cents)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {fields.map((f) => {
              const req = addressFieldRequired(block, f.key);
              return (
                <div key={f.key} className={f.key === "line1" || f.key === "name" ? "sm:col-span-2" : ""}>
                  <InertField label={f.key === "line2" && req ? "Apt / suite" : f.label} required={req}>
                    {f.key === "state" && !block.international ? (
                      <select disabled className={inputCls}>
                        <option>{US_STATES[0]?.name ?? "Select state"}</option>
                      </select>
                    ) : (
                      <input disabled className={inputCls} />
                    )}
                  </InertField>
                </div>
              );
            })}
          </div>
          {ctx.notesPlacement === "address" && (
            <InertField label="Order Notes">
              <textarea disabled rows={2} className={inputCls} />
            </InertField>
          )}
        </div>
      );
    }
    case "payment_instructions": {
      if (!block.text && (block.methods ?? []).length === 0)
        return <p className="text-sm text-neutral-500">No payment text or methods yet. Add them in the Payment Info panel.</p>;
      return (
        <div className="space-y-3">
          {!grouped && <p className="font-semibold">How to pay</p>}
          {block.text && <p className="whitespace-pre-wrap text-sm leading-6 text-neutral-700">{block.text}</p>}
          <div className="space-y-2">
            {(block.methods ?? []).map((m) => (
              <div key={m.id} className="flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm">
                <span className="h-4 w-4 rounded-full border border-neutral-400" />
                <span className="font-medium">{m.label || "Payment method"}</span>
                {m.address && <span className="truncate text-neutral-500">{m.address}</span>}
              </div>
            ))}
          </div>
        </div>
      );
    }
    case "payment_proof":
      return (
        <div>
          {!grouped && (
            <p className="font-semibold">
              Payment proof {block.required && <span className="text-red-600">*</span>}
            </p>
          )}
          <p className="mt-1 text-sm text-neutral-600">
            {block.instructions || "Upload a screenshot or receipt of your payment."}
          </p>
          <div className="mt-2 rounded-lg border border-dashed border-neutral-300 px-3 py-4 text-center text-sm text-neutral-500">
            Upload payment proof
          </div>
        </div>
      );
    case "coupon":
      return (
        <div>
          {!grouped && <p className="font-semibold">Coupon code</p>}
          {block.text && <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-600">{block.text}</p>}
          <div className="mt-2 flex gap-2">
            <input disabled className={`${inputCls} mt-0 uppercase`} placeholder="CODE" />
            <span className="shrink-0 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white">Apply</span>
          </div>
        </div>
      );
    case "heading":
      return <HeadingSection block={block} />;
    case "hyperlink":
      return <HyperlinkSection block={block} accent="#059669" />;
    case "divider":
      return <DividerSection block={block} />;
    case "image":
      return <ImageSection block={block} />;
    case "section":
      return <SectionHeader block={block} cardCls="" cardStyle={{}} />;
    case "agreement":
      return (
        <AgreementSection
          block={block}
          answers={{}}
          onToggle={() => undefined}
          accent="#059669"
          cardCls=""
          cardStyle={{}}
        />
      );
    case "countdown":
      return (
        <CountdownBlock
          title={block.heading}
          text={block.text}
          targetMs={countdownTargetMs(block.target_date, block.target_time, block.target_tz)}
        />
      );
    case "text_panel":
      if (!block.text && !block.heading)
        return <p className="text-sm text-neutral-500">Empty text box. Add text in the panel.</p>;
      return (
        <div>
          {block.heading && <p className="font-semibold">{block.heading}</p>}
          {block.text && <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-neutral-700">{block.text}</p>}
        </div>
      );
    case "confirmation":
      return (
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" disabled className="mt-0.5 h-5 w-5 shrink-0" />
          <span className="whitespace-pre-wrap leading-6">{block.text || block.label || "Confirmation text"}</span>
        </label>
      );
    case "hidden":
      return <p className="text-sm text-neutral-500">Hidden field: buyers never see it; its value rides with the order.</p>;
    case "calculation":
      return (
        <div>
          <p className="text-sm font-medium">{block.label || "Calculation"}</p>
          <div className="mt-1 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-500">
            Computed from other fields
          </div>
        </div>
      );
    default: {
      // Field blocks: label + representative inert control.
      const options = block.options ?? [];
      return (
        <div>
          <p className="text-sm font-medium">
            {block.label || "Untitled question"}
            {block.required && <span className="text-red-600"> *</span>}
          </p>
          {block.help_text && <p className="text-xs text-neutral-500">{block.help_text}</p>}
          <div className="mt-1">
            {block.type === "long_text" ? (
              <textarea disabled rows={2} className={inputCls} placeholder={block.placeholder} />
            ) : block.type === "dropdown" || block.type === "multi_select" ? (
              <select disabled className={inputCls}>
                <option>{options[0] ?? "Choose…"}</option>
              </select>
            ) : block.type === "checkboxes" || block.type === "radio" || block.type === "poll" ? (
              <div className="space-y-1.5 pt-1">
                {(options.length ? options : ["Option 1", "Option 2"]).slice(0, 4).map((o, i) => (
                  <p key={i} className="flex items-center gap-2 text-sm text-neutral-600">
                    <span className={`h-4 w-4 border border-neutral-400 ${block.type === "checkboxes" ? "rounded" : "rounded-full"}`} />
                    {o}
                  </p>
                ))}
              </div>
            ) : block.type === "rating" ? (
              <p className="text-lg tracking-widest text-neutral-400">☆☆☆☆☆</p>
            ) : block.type === "slider" ? (
              <div className="flex items-center gap-3 pt-2">
                <span className="h-1.5 flex-1 rounded-full bg-neutral-200" />
                <span className="text-sm text-neutral-500">{block.slider_start ?? 0}</span>
              </div>
            ) : block.type === "file_upload" ? (
              <div className="rounded-lg border border-dashed border-neutral-300 px-3 py-3 text-center text-sm text-neutral-500">
                Upload a file
              </div>
            ) : block.type === "image_choice" ? (
              <div className="flex gap-2 pt-1">
                {(block.image_options ?? []).slice(0, 3).map((o, i) =>
                  o.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={i} src={o.image_url} alt="" className="h-14 w-14 rounded-lg border border-neutral-200 object-cover" />
                  ) : (
                    <span key={i} className="flex h-14 w-14 items-center justify-center rounded-lg border border-neutral-200 bg-neutral-50 text-xs text-neutral-400">
                      {o.label || "Image"}
                    </span>
                  ),
                )}
                {(block.image_options ?? []).length === 0 && (
                  <span className="text-sm text-neutral-500">No image options yet.</span>
                )}
              </div>
            ) : (
              <input
                disabled
                type={block.type === "date" ? "date" : block.type === "time" ? "time" : "text"}
                className={inputCls}
                placeholder={block.placeholder}
              />
            )}
          </div>
        </div>
      );
    }
  }
}
