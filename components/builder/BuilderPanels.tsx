"use client";

import { useState } from "react";
import {
  BlockEditorFields,
  ConditionsEditor,
  CouponsEditor,
  PaymentMethodsEditor,
  ProductDisplayEditor,
  ProductsEditor,
  PromotionsEditor,
  SalesEditor,
  ShippingEditor,
  StyleEditor,
  inputCls,
  labelCls,
  type CouponDraft,
  type ProductDraft,
  type PromoDraft,
  type ShippingDraft,
} from "@/components/builder-editors";
import {
  addressFieldRequired,
  blockBadge,
  blockDisplayName,
  customerInfoConfig,
  mergeIntoAbove,
  removeFromGroup,
  type AddressFieldKey,
} from "@/lib/builder-model";
import {
  DEFAULT_PRODUCT_TAGS,
  DEFAULT_USERNAME_LABEL,
  copyPaymentMethodForForm,
  type Block,
  type FormSettings,
  type PaymentMethod,
} from "@/lib/types";

/**
 * The right-side properties panel (reference §3): clicking a canvas
 * card (or an in-use rail section) opens its settings here. Every
 * panel reuses the existing editors and ends with our STYLE and
 * CONDITIONAL LOGIC sections, as the reference does.
 */
export interface PanelCtx {
  userId: string;
  blocks: Block[];
  updateBlock: (id: string, patch: Partial<Block>) => void;
  setBlocks: (b: Block[]) => void;
  products: ProductDraft[];
  setProducts: (p: ProductDraft[]) => void;
  shipping: ShippingDraft[];
  setShipping: (s: ShippingDraft[]) => void;
  coupons: CouponDraft[];
  setCoupons: (c: CouponDraft[]) => void;
  promotions: PromoDraft[];
  setPromotions: (p: PromoDraft[]) => void;
  settings: FormSettings;
  setSettings: (s: FormSettings) => void;
  savedPayments: PaymentMethod[];
  onSavePaymentToAccount: (m: PaymentMethod) => void;
  onError: (msg: string) => void;
  uploadImage: (file: File, apply: (url: string) => void) => void;
  onClose: () => void;
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-start gap-2 text-sm font-medium ${disabled ? "opacity-50" : ""}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0"
      />
      <span>
        {label}
        {hint && <span className="mt-0.5 block text-xs font-normal text-neutral-500">{hint}</span>}
      </span>
    </label>
  );
}

function MergeToggle({ block, ctx }: { block: Block; ctx: PanelCtx }) {
  const idx = ctx.blocks.findIndex((b) => b.id === block.id);
  const above = idx > 0 ? ctx.blocks[idx - 1] : null;
  const grouped = Boolean(block.group_id);
  const canMerge = grouped || (above != null && above.type !== "page_break");
  return (
    <Toggle
      label="Merge"
      hint={
        grouped
          ? "This card shares one container with the card above on the public form."
          : "Share one container with the card above; both headings are hidden there."
      }
      checked={grouped}
      disabled={!canMerge}
      onChange={(v) =>
        ctx.setBlocks(
          v ? mergeIntoAbove(ctx.blocks, block.id) : removeFromGroup(ctx.blocks, block.id),
        )
      }
    />
  );
}

function StyleAndConditions({ block, ctx }: { block: Block; ctx: PanelCtx }) {
  return (
    <>
      <div className="border-t border-neutral-100 pt-3">
        <StyleEditor block={block} update={ctx.updateBlock} />
      </div>
      <ConditionsEditor block={block} blocks={ctx.blocks} update={ctx.updateBlock} />
    </>
  );
}

const tabBtn = (active: boolean) =>
  `rounded-md px-2.5 py-1.5 text-xs font-semibold ${
    active ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
  }`;

export default function BuilderPanels({ block, ctx }: { block: Block; ctx: PanelCtx }) {
  const [productTab, setProductTab] = useState<"products" | "sales" | "shipping" | "display" | "tags">("products");
  const [payTab, setPayTab] = useState<"methods" | "text">("methods");
  const [showCoupons, setShowCoupons] = useState(false);
  const { settings, setSettings } = ctx;
  const update = ctx.updateBlock;

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm lg:sticky lg:top-24">
      <div className="flex items-center gap-2">
        <span className="shrink-0 rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">
          {blockBadge(block)}
        </span>
        <h2 className="min-w-0 flex-1 truncate font-semibold">{blockDisplayName(block)}</h2>
        <button
          type="button"
          onClick={ctx.onClose}
          className="rounded-md px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100"
          aria-label="Close settings"
        >
          ✕
        </button>
      </div>

      <div className="mt-4 space-y-4">
        {block.type === "form_header" && (
          <>
            <div className="grid gap-3">
              <label className={labelCls}>
                Size
                <select
                  value={block.header_size ?? "medium"}
                  onChange={(e) => update(block.id, { header_size: e.target.value as Block["header_size"] })}
                  className={inputCls}
                >
                  <option value="small">Small</option>
                  <option value="medium">Medium</option>
                  <option value="large">Large</option>
                </select>
              </label>
              <label className={labelCls}>
                Alignment
                <select
                  value={block.header_align ?? "left"}
                  onChange={(e) => update(block.id, { header_align: e.target.value as Block["header_align"] })}
                  className={inputCls}
                >
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </label>
              <Toggle
                label="Show logo"
                checked={Boolean(block.show_logo)}
                onChange={(v) => update(block.id, { show_logo: v })}
              />
              {block.show_logo && (
                <label className={labelCls}>
                  Logo image URL
                  <input
                    value={block.logo_url ?? ""}
                    onChange={(e) => update(block.id, { logo_url: e.target.value })}
                    className={inputCls}
                    placeholder="https://..."
                  />
                </label>
              )}
              {block.show_logo && (
                <label className="inline-block w-fit cursor-pointer rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50">
                  Upload logo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) ctx.uploadImage(f, (url) => update(block.id, { logo_url: url }));
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </div>
            <BlockEditorFields
              block={block}
              blocks={ctx.blocks}
              update={update}
              userId={ctx.userId}
              onError={ctx.onError}
              savedPayments={ctx.savedPayments}
              onSavePaymentToAccount={ctx.onSavePaymentToAccount}
              uploadImage={ctx.uploadImage}
            />
          </>
        )}

        {block.type === "products" && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["products", "Products"],
                  ["sales", "Sales"],
                  ["shipping", "Shipping"],
                  ["display", "Display"],
                  ["tags", "Tags"],
                ] as const
              ).map(([key, label]) => (
                <button key={key} type="button" onClick={() => setProductTab(key)} className={tabBtn(productTab === key)}>
                  {label}
                </button>
              ))}
            </div>
            {productTab === "products" && (
              <ProductsEditor
                userId={ctx.userId}
                products={ctx.products}
                setProducts={ctx.setProducts}
                onError={ctx.onError}
              />
            )}
            {productTab === "sales" && (
              <div className="space-y-6">
                <SalesEditor sale={settings.sale} setSale={(sale) => setSettings({ ...settings, sale })} />
                <PromotionsEditor promotions={ctx.promotions} setPromotions={ctx.setPromotions} products={ctx.products} />
              </div>
            )}
            {productTab === "shipping" && (
              <div className="space-y-4">
                <ShippingEditor options={ctx.shipping} setOptions={ctx.setShipping} />
                <Toggle
                  label="Require Shipping Method"
                  hint="Buyers must pick a shipping method when options exist."
                  checked={settings.shipping_required !== false}
                  onChange={(v) => setSettings({ ...settings, shipping_required: v })}
                />
              </div>
            )}
            {productTab === "display" && (
              <ProductDisplayEditor
                display={settings.product_display}
                setDisplay={(product_display) => setSettings({ ...settings, product_display })}
              />
            )}
            {productTab === "tags" && (
              <div className="space-y-4">
                <Toggle
                  label="Show product tags"
                  checked={settings.product_display?.show_tags !== false}
                  onChange={(v) =>
                    setSettings({ ...settings, product_display: { ...settings.product_display, show_tags: v } })
                  }
                />
                <label className={labelCls}>
                  Products with this tag show first
                  <select
                    value={settings.product_display?.tags_first ?? ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        product_display: {
                          ...settings.product_display,
                          tags_first: e.target.value || undefined,
                        },
                      })
                    }
                    className={inputCls}
                  >
                    <option value="">Catalog order</option>
                    {Array.from(
                      new Set([
                        ...DEFAULT_PRODUCT_TAGS.map((t) => t.label),
                        ...ctx.products.flatMap((p) =>
                          (p.tags ?? []).map((t) => t.trim()).filter(Boolean),
                        ),
                      ]),
                    ).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-xs text-neutral-500">
                  Per-product tags and each product&apos;s Sold goal are edited on the
                  product itself under the Products tab. The booth-wide MOQ lives in
                  Settings and on the MOQ Progress block.
                </p>
              </div>
            )}
            <StyleAndConditions block={block} ctx={ctx} />
          </>
        )}

        {block.type === "customer_info" && (
          <>
            <div className="grid gap-3">
              <label className={labelCls}>
                Title
                <input
                  value={block.heading ?? ""}
                  onChange={(e) => update(block.id, { heading: e.target.value })}
                  className={inputCls}
                  placeholder="Your details"
                />
              </label>
              <Toggle
                label="Required"
                checked={customerInfoConfig(block).required}
                onChange={(v) => update(block.id, { required: v })}
              />
              <Toggle
                label="Show Full Name"
                checked={customerInfoConfig(block).showFullName}
                onChange={(v) => update(block.id, { show_full_name: v })}
              />
              <Toggle
                label="Show Email"
                hint="The contact field: Telegram handle, email, or phone."
                checked={customerInfoConfig(block).showEmail}
                onChange={(v) => update(block.id, { show_email: v })}
              />
              <Toggle
                label="Confirm Email"
                hint="Adds a second contact field that must match the first."
                checked={customerInfoConfig(block).confirmEmail}
                onChange={(v) => update(block.id, { confirm_email: v })}
              />
              <Toggle
                label="Show Display Name"
                hint="An optional name stored with the order."
                checked={customerInfoConfig(block).showDisplayName}
                onChange={(v) => update(block.id, { show_display_name: v })}
              />
              <Toggle
                label="Show Username"
                checked={customerInfoConfig(block).showUsername}
                onChange={(v) => update(block.id, { show_username: v })}
              />
              <label className={labelCls}>
                Username Platforms
                <select
                  value={block.username_label ?? ""}
                  onChange={(e) => update(block.id, { username_label: e.target.value || undefined })}
                  className={inputCls}
                >
                  <option value="">Telegram / Discord / WhatsApp (default)</option>
                  <option value="Username (Telegram)">Telegram</option>
                  <option value="Username (Discord)">Discord</option>
                  <option value="Username (WhatsApp)">WhatsApp</option>
                  <option value="Username (TikTok)">TikTok</option>
                </select>
              </label>
              <label className={labelCls}>
                Username label (custom)
                <input
                  value={block.username_label ?? ""}
                  onChange={(e) => update(block.id, { username_label: e.target.value })}
                  className={inputCls}
                  placeholder={DEFAULT_USERNAME_LABEL}
                />
                <span className="mt-1 block text-xs font-normal text-neutral-500">
                  The field always shows a fixed @ prefix. Picking a platform above writes
                  its label here; type to customize.
                </span>
              </label>
              <MergeToggle block={block} ctx={ctx} />
            </div>
            <StyleAndConditions block={block} ctx={ctx} />
          </>
        )}

        {block.type === "address" && (
          <>
            <div className="grid gap-3">
              <Toggle
                label="Required"
                hint="Off makes the whole address optional."
                checked={block.required !== false}
                onChange={(v) => update(block.id, { required: v })}
              />
              <Toggle
                label="Accept International Addresses"
                hint="State / province becomes a free-text field."
                checked={Boolean(block.international)}
                onChange={(v) => update(block.id, { international: v })}
              />
              <label className={labelCls}>
                Order Notes Field
                <select
                  value={
                    block.show_order_notes === true
                      ? "address"
                      : block.show_order_notes === false
                        ? "hidden"
                        : "customer_info"
                  }
                  onChange={(e) =>
                    update(block.id, {
                      show_order_notes:
                        e.target.value === "address"
                          ? true
                          : e.target.value === "hidden"
                            ? false
                            : undefined,
                    })
                  }
                  className={inputCls}
                >
                  <option value="address">Show with the address</option>
                  <option value="customer_info">Show with Name &amp; Email (default)</option>
                  <option value="hidden">Hidden</option>
                </select>
              </label>
              <MergeToggle block={block} ctx={ctx} />
              <div>
                <p className="text-sm font-semibold">REQUIRED ADDRESS FIELDS</p>
                <div className="mt-2 grid gap-2.5">
                  {(
                    [
                      ["line1", "Street"],
                      ["line2", "Apt / Unit"],
                      ["city", "City"],
                      ["state", "State"],
                      ["postal", "ZIP Code"],
                    ] as [AddressFieldKey, string][]
                  ).map(([key, label]) => (
                    <Toggle
                      key={key}
                      label={label}
                      checked={addressFieldRequired(block, key)}
                      onChange={(v) =>
                        update(block.id, {
                          address_required_fields: {
                            ...block.address_required_fields,
                            [key]: v,
                          },
                        })
                      }
                    />
                  ))}
                </div>
                <p className="mt-2 text-xs text-neutral-500">
                  Full name and country are always collected. Field requirements apply
                  while the address itself is required.
                </p>
              </div>
            </div>
            <StyleAndConditions block={block} ctx={ctx} />
          </>
        )}

        {block.type === "payment_instructions" && (
          <>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => setPayTab("methods")} className={tabBtn(payTab === "methods")}>
                Methods
              </button>
              <button type="button" onClick={() => setPayTab("text")} className={tabBtn(payTab === "text")}>
                Text
              </button>
            </div>
            {payTab === "methods" && (
              <div className="grid gap-3">
                <Toggle
                  label="Request payment later"
                  hint="Buyers can order without proof or a transaction ID; the order is marked payment due."
                  checked={Boolean(settings.request_payment_later)}
                  onChange={(v) => setSettings({ ...settings, request_payment_later: v })}
                />
                <PaymentMethodsEditor
                  methods={block.methods ?? []}
                  onChange={(methods) => update(block.id, { methods })}
                  userId={ctx.userId}
                  onError={ctx.onError}
                  savedMethods={ctx.savedPayments}
                  onImportSaved={(s) =>
                    update(block.id, {
                      methods: [...(block.methods ?? []), copyPaymentMethodForForm(s)],
                    })
                  }
                  onSaveToAccount={ctx.onSavePaymentToAccount}
                />
              </div>
            )}
            {payTab === "text" && (
              <label className={labelCls}>
                Payment text (shown above the methods)
                <textarea
                  value={block.text ?? ""}
                  onChange={(e) => update(block.id, { text: e.target.value })}
                  rows={4}
                  className={inputCls}
                  placeholder="Pay within 24 hours of ordering..."
                />
              </label>
            )}
            <div className="grid gap-3">
              <Toggle
                label="Required"
                hint={
                  block.required !== false
                    ? "On: buyers must choose a payment method to place an order."
                    : "Off: buyers can order without choosing a method; a chosen method's own rules still apply."
                }
                checked={block.required !== false}
                onChange={(v) => update(block.id, { required: v })}
              />
              <MergeToggle block={block} ctx={ctx} />
            </div>
            <StyleAndConditions block={block} ctx={ctx} />
          </>
        )}

        {block.type === "payment_proof" && (
          <>
            <div className="grid gap-3">
              <label className={labelCls}>
                Description
                <input
                  value={block.instructions ?? ""}
                  onChange={(e) => update(block.id, { instructions: e.target.value })}
                  className={inputCls}
                  placeholder="Upload a screenshot of your payment"
                />
              </label>
              <Toggle
                label="Auto-mark order Paid when you verify payment proof"
                hint="Adds a one-click Verify proof & mark Paid action on the order page."
                checked={Boolean(block.auto_mark_paid)}
                onChange={(v) => update(block.id, { auto_mark_paid: v })}
              />
              <Toggle
                label="Required"
                checked={Boolean(block.required)}
                onChange={(v) => update(block.id, { required: v })}
              />
              <MergeToggle block={block} ctx={ctx} />
            </div>
            <StyleAndConditions block={block} ctx={ctx} />
          </>
        )}

        {block.type === "coupon" && !showCoupons && (
          <>
            <div className="grid gap-3">
              <label className={labelCls}>
                Description
                <input
                  value={block.text ?? ""}
                  onChange={(e) => update(block.id, { text: e.target.value })}
                  className={inputCls}
                  placeholder="Optional text above the code box"
                />
              </label>
              <Toggle
                label="Allow Multiple Codes"
                checked={Boolean(settings.allow_multiple_coupons)}
                onChange={(v) => setSettings({ ...settings, allow_multiple_coupons: v })}
              />
              <button
                type="button"
                onClick={() => setShowCoupons(true)}
                className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700"
              >
                Manage Coupons
              </button>
              <MergeToggle block={block} ctx={ctx} />
            </div>
            <StyleAndConditions block={block} ctx={ctx} />
          </>
        )}
        {block.type === "coupon" && showCoupons && (
          <div>
            <button
              type="button"
              onClick={() => setShowCoupons(false)}
              className="text-sm font-medium text-emerald-700 underline"
            >
              ← Back to Coupon Code settings
            </button>
            <div className="mt-3">
              <CouponsEditor
                coupons={ctx.coupons}
                setCoupons={ctx.setCoupons}
                products={ctx.products}
                allowMultiple={Boolean(settings.allow_multiple_coupons)}
                setAllowMultiple={(b) => setSettings({ ...settings, allow_multiple_coupons: b })}
              />
            </div>
          </div>
        )}

        {block.type === "moq_progress" && (
          <>
            <div className="grid gap-3">
              <label className={labelCls}>
                Title
                <input
                  value={block.heading ?? ""}
                  onChange={(e) => update(block.id, { heading: e.target.value })}
                  className={inputCls}
                  placeholder={`Minimum order: ${settings.moq} items`}
                />
              </label>
              <label className={labelCls}>
                Helper Text
                <input
                  value={block.text ?? ""}
                  onChange={(e) => update(block.id, { text: e.target.value })}
                  className={inputCls}
                  placeholder="Add N more items to order."
                />
              </label>
              <label className={labelCls}>
                Minimum order quantity (MOQ)
                <input
                  type="number"
                  min="0"
                  value={settings.moq}
                  onChange={(e) => setSettings({ ...settings, moq: Number(e.target.value) })}
                  className={inputCls}
                />
                <span className="mt-1 block text-xs font-normal text-neutral-500">
                  The bar tracks the buyer&apos;s cart toward this booth-wide goal.
                </span>
              </label>
              <div>
                <p className="text-sm font-medium">Products in this progress bar</p>
                {ctx.products.filter(
                  (p) => p.sold_goal != null && p.sold_goal > 0 && p.name.trim(),
                ).length === 0 ? (
                  <p className="mt-1 text-xs text-neutral-500">
                    Turn on Sold goal for products to show per-product progress.
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-1">
                    {ctx.products
                      .filter((p) => p.sold_goal != null && p.sold_goal > 0 && p.name.trim())
                      .map((p) => (
                        <li
                          key={p.id ?? p.name}
                          className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-1.5 text-sm"
                        >
                          <span className="min-w-0 truncate">{p.name}</span>
                          <span className="shrink-0 text-xs font-medium text-neutral-500">
                            Goal {p.sold_goal}
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
                <p className="mt-1 text-xs text-neutral-500">
                  Goals are set per product, under the Products tab on each
                  product&apos;s Sold goal toggle. Products with a goal also get a
                  progress bar inside their public product card.
                </p>
              </div>
            </div>
            <StyleAndConditions block={block} ctx={ctx} />
          </>
        )}

        {![
          "form_header",
          "products",
          "customer_info",
          "address",
          "payment_instructions",
          "payment_proof",
          "coupon",
          "moq_progress",
        ].includes(block.type) && (
          <BlockEditorFields
            block={block}
            blocks={ctx.blocks}
            update={update}
            userId={ctx.userId}
            onError={ctx.onError}
            savedPayments={ctx.savedPayments}
            onSavePaymentToAccount={ctx.onSavePaymentToAccount}
            uploadImage={ctx.uploadImage}
          />
        )}
      </div>
    </div>
  );
}
