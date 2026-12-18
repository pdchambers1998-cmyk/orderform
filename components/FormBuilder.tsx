"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabase/client";
import {
  BlocksEditor,
  CouponsEditor,
  ProductsEditor,
  PromotionsEditor,
  SalesEditor,
  ShippingEditor,
  ThemeEditor,
  addBtnCls,
  inputCls,
  labelCls,
  sectionCls,
  type CouponDraft,
  type ProductDraft,
  type PromoDraft,
  type ShippingDraft,
} from "@/components/builder-editors";
import {
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  defaultBlocks,
  isSavedPaymentDuplicate,
  productLayout,
  slugify,
  type Block,
  type Coupon,
  type BoothForm,
  type FormSettings,
  type FormTheme,
  type PaymentMethod,
  type Product,
  type Promotion,
  type ShippingOption,
} from "@/lib/types";
import { writePreviewSnapshot, type PreviewSnapshot } from "@/lib/preview";
import { validateFormSave, type SaveIssueGroup } from "@/lib/save-validation";
import { SaveIssuesAlert, SaveStatePill } from "@/components/save-ux";

interface CollaboratorRow {
  id: string;
  invited_email: string;
  user_id: string | null;
  role: string;
}

/**
 * A collapsible builder section (de-clutter pass): collapsed, it is one
 * slim bar with the section title; open, the editor renders as before.
 * Children stay MOUNTED while collapsed (hidden, not unmounted) so an
 * editor's internal UI state survives a collapse/expand round trip.
 */
function BuilderSection({
  id,
  title,
  defaultOpen = false,
  children,
}: {
  id: string;
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div id={id} className="scroll-mt-28">
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center justify-between rounded-xl bg-white px-5 py-4 text-left shadow-sm hover:bg-neutral-50"
        >
          <span className="font-semibold">{title}</span>
          <span className="text-sm text-neutral-400">▸ Show</span>
        </button>
      )}
      <div className={open ? undefined : "hidden"}>
        <div className="mb-1 flex items-center justify-end px-1">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="text-xs font-medium text-neutral-500 hover:text-neutral-800"
          >
            Collapse {title} ▴
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

interface Props {
  userId: string;
  initialForm?: BoothForm | null;
  initialProducts?: Product[];
  initialShipping?: ShippingOption[];
  initialCoupons?: Coupon[];
  initialPromotions?: Promotion[];
}

export default function FormBuilder({
  userId,
  initialForm,
  initialProducts,
  initialShipping,
  initialCoupons,
  initialPromotions,
}: Props) {
  const router = useRouter();
  const isOwner = !initialForm || initialForm.owner_id === userId;
  const [title, setTitle] = useState(initialForm?.title ?? "");
  const [slug, setSlug] = useState(initialForm?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(initialForm));
  const [description, setDescription] = useState(initialForm?.description ?? "");
  const [status, setStatus] = useState(initialForm?.status ?? "draft");
  const [blocks, setBlocks] = useState<Block[]>(initialForm?.blocks ?? defaultBlocks());
  const [theme, setTheme] = useState<FormTheme>({ ...DEFAULT_THEME, ...(initialForm?.theme ?? {}) });
  const [settings, setSettings] = useState<FormSettings>({
    ...DEFAULT_SETTINGS,
    ...(initialForm?.settings ?? {}),
  });
  const [products, setProducts] = useState<ProductDraft[]>(
    (initialProducts ?? []).map((p) => ({
      ...p,
      image_urls: p.image_urls ?? (p.image_url ? [p.image_url] : []),
    })),
  );
  const [shipping, setShipping] = useState<ShippingDraft[]>(
    (initialShipping ?? []).map((s) => ({ ...s })),
  );
  const [coupons, setCoupons] = useState<CouponDraft[]>(
    (initialCoupons ?? []).map((c) => ({ ...c })),
  );
  const [promotions, setPromotions] = useState<PromoDraft[]>(
    (initialPromotions ?? []).map((p) => ({ ...p })),
  );
  const [collaborators, setCollaborators] = useState<CollaboratorRow[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [dangerConfirm, setDangerConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [saveIssues, setSaveIssues] = useState<SaveIssueGroup[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  // -------------------------------------------- save state (P0-2, no autosave)
  // the reference product semantics: changes are saved ONLY when the seller clicks Save.
  // Dirty = the current document differs from the last saved (or initial)
  // signature. The baseline is the signature of the state as it was when
  // the last save succeeded, so post-save the pill reads "Saved" even
  // though the save writes normalized values (trimmed names, dropped
  // blank coupon rows) that differ slightly from the in-memory drafts.
  function docSignature(d: {
    title: string;
    slug: string;
    description: string;
    status: string;
    blocks: Block[];
    theme: FormTheme;
    settings: FormSettings;
    products: ProductDraft[];
    shipping: ShippingDraft[];
    coupons: CouponDraft[];
    promotions: PromoDraft[];
  }): string {
    return JSON.stringify({
      title: d.title,
      slug: d.slug,
      description: d.description,
      status: d.status,
      blocks: d.blocks,
      theme: d.theme,
      settings: d.settings,
      products: d.products,
      shipping: d.shipping,
      coupons: d.coupons,
      promotions: d.promotions,
    });
  }
  const currentDoc = {
    title, slug, description, status, blocks, theme, settings,
    products, shipping, coupons, promotions,
  };
  const currentSignature = docSignature(currentDoc);
  const savedSignatureRef = useRef<string | null>(null);
  if (savedSignatureRef.current === null) savedSignatureRef.current = currentSignature;
  // A brand-new form is always "unsaved" until its first save creates it.
  const dirty = !initialForm || currentSignature !== savedSignatureRef.current;

  useEffect(() => {
    if (dirty) setSavedNote(null);
  }, [dirty]);

  useEffect(() => {
    if (saveIssues.length) alertRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [saveIssues]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  function jumpToSection(anchor: string) {
    document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ------------------------------------------------------------- undo history
  // In-memory snapshot stack over the collection state (blocks, products,
  // shipping, coupons, promotions). Every tracked setter records the
  // pre-change snapshot (bursts within 500 ms coalesce into one entry, so
  // typing does not flood the stack). Covers block add/delete/reorder and
  // product delete, plus every other edit made through those setters.
  // Title/theme/settings edits are not tracked (see PARITY P0-2 report).
  interface HistorySnapshot {
    blocks: Block[];
    products: ProductDraft[];
    shipping: ShippingDraft[];
    coupons: CouponDraft[];
    promotions: PromoDraft[];
  }
  const historyRef = useRef<HistorySnapshot[]>([]);
  const lastHistoryPushRef = useRef(0);
  const [historyDepth, setHistoryDepth] = useState(0);

  function pushHistory() {
    const now = Date.now();
    if (now - lastHistoryPushRef.current < 500) return;
    lastHistoryPushRef.current = now;
    historyRef.current.push({ blocks, products, shipping, coupons, promotions });
    if (historyRef.current.length > 50) historyRef.current.shift();
    setHistoryDepth(historyRef.current.length);
  }

  function setBlocksTracked(next: Block[]) {
    if (JSON.stringify(next) === JSON.stringify(blocks)) return;
    pushHistory();
    setBlocks(next);
  }
  function setProductsTracked(next: ProductDraft[]) {
    if (JSON.stringify(next) === JSON.stringify(products)) return;
    pushHistory();
    setProducts(next);
  }
  function setShippingTracked(next: ShippingDraft[]) {
    if (JSON.stringify(next) === JSON.stringify(shipping)) return;
    pushHistory();
    setShipping(next);
  }
  function setCouponsTracked(next: CouponDraft[]) {
    if (JSON.stringify(next) === JSON.stringify(coupons)) return;
    pushHistory();
    setCoupons(next);
  }
  function setPromotionsTracked(next: PromoDraft[]) {
    if (JSON.stringify(next) === JSON.stringify(promotions)) return;
    pushHistory();
    setPromotions(next);
  }

  function onUndo() {
    const snap = historyRef.current.pop();
    if (!snap) return;
    setHistoryDepth(historyRef.current.length);
    // The restore itself must not be recorded as a fresh edit.
    lastHistoryPushRef.current = Date.now();
    setBlocks(snap.blocks);
    setProducts(snap.products);
    setShipping(snap.shipping);
    setCoupons(snap.coupons);
    setPromotions(snap.promotions);
    setToast("Undone");
  }

  useEffect(() => {
    if (!initialForm) return;
    fetch(`/api/share?form_id=${initialForm.id}`)
      .then((r) => r.json())
      .then((d: { data?: CollaboratorRow[] }) => setCollaborators(d.data ?? []))
      .catch(() => undefined);
  }, [initialForm]);

  // --------------------------------------- saved payments (P0-7, account)
  // Account-level saved payment methods live on the seller's profile and
  // are managed in Settings; the builder reads them so a form's methods
  // can be added from (and saved back to) that one list.
  const [savedPayments, setSavedPayments] = useState<PaymentMethod[]>([]);
  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    void supabase
      .from("profiles")
      .select("saved_payment_methods")
      .eq("id", userId)
      .single()
      .then(({ data }) => {
        const rows = (data?.saved_payment_methods ?? []) as PaymentMethod[];
        if (Array.isArray(rows)) setSavedPayments(rows);
      });
  }, [userId]);

  async function savePaymentToAccount(m: PaymentMethod) {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    if (isSavedPaymentDuplicate(savedPayments, m)) {
      setToast("Already in your saved payments");
      return;
    }
    const next = [...savedPayments, { ...m }];
    const { error } = await supabase
      .from("profiles")
      .update({ saved_payment_methods: next })
      .eq("id", userId);
    if (error) {
      setError(`Could not save that payment method: ${error.message}`);
      return;
    }
    setSavedPayments(next);
    setToast("Saved to your saved payments");
  }

  // ------------------------------------------------------------- collection sync
  async function syncCollection<T extends { id?: string }>(
    table: string,
    formId: string,
    drafts: T[],
    toRow: (d: T, formId: string, idx: number) => Record<string, unknown>,
    initial: { id: string }[],
  ) {
    const supabase = getBrowserSupabase()!;
    const keep: string[] = [];
    for (let i = 0; i < drafts.length; i++) {
      const row = toRow(drafts[i], formId, i);
      if (drafts[i].id) {
        const { error } = await supabase.from(table).update(row).eq("id", drafts[i].id);
        if (error) throw error;
        keep.push(drafts[i].id!);
      } else {
        const { data, error } = await supabase.from(table).insert(row).select("id").single();
        if (error) throw error;
        keep.push(data.id as string);
      }
    }
    const removed = initial.map((x) => x.id).filter((id) => !keep.includes(id));
    if (removed.length) {
      const { error } = await supabase.from(table).delete().in("id", removed);
      if (error) throw error;
    }
    return keep;
  }

  async function onSave(newStatus?: "draft" | "published") {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    setError(null);
    setSavedNote(null);
    const finalSlug = slugify(slug || title);
    // Save validation (P0-2): a blocked save writes nothing and lists the
    // problems in the alert area, the reference product style. This replaces the old
    // behavior of silently dropping blank-named rows and clamping
    // negative prices to 0.
    const issues = validateFormSave({ title, slug: finalSlug, blocks, products, shipping, sale: settings.sale, coupons });
    setSaveIssues(issues);
    if (issues.length) return;
    setBusy(true);
    try {
      const targetStatus = newStatus ?? status;
      let formId = initialForm?.id;
      const payload = {
        owner_id: initialForm?.owner_id ?? userId,
        slug: finalSlug,
        title: title.trim(),
        description: description.trim() || null,
        status: targetStatus,
        blocks,
        theme,
        settings,
        updated_at: new Date().toISOString(),
      };
      if (formId) {
        const { error } = await supabase.from("forms").update(payload).eq("id", formId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("forms").insert(payload).select("id").single();
        if (error) throw error;
        formId = data.id as string;
      }
      setStatus(targetStatus);

      const productIds = await syncCollection(
        "products",
        formId,
        products.filter((p) => p.name.trim()),
        (p, fid, i) => {
          const imgs = (p.image_urls ?? []).map((u) => u.trim()).filter(Boolean);
          const cover = imgs[0] ?? (p.image_url?.trim() || null);
          return {
            form_id: fid,
            name: p.name.trim(),
            description: p.description?.trim() || null,
            image_url: cover,
            image_urls: imgs.length ? imgs : cover ? [cover] : [],
            label: p.label?.trim() || null,
            category: p.category?.trim() || null,
            price_cents: Math.max(0, p.price_cents),
            compare_at_cents: p.compare_at_cents,
            sale_price_cents: p.sale_price_cents,
            sale_ends_at: p.sale_ends_at,
            variants: p.variants.filter((v) => v.name.trim()),
            pricing_tiers: p.pricing_tiers,
            stock_quantity: p.stock_quantity,
            sort_order: i,
            is_active: p.is_active,
            // P1-10 product completeness (columns from
            // migration-2026-12-17-products.sql, NOT run at build time).
            volume_size: p.volume_size?.trim() || null,
            links: (p.links ?? []).map((u) => u.trim()).filter(Boolean).slice(0, 8),
            tags: (p.tags ?? []).map((t) => t.trim()).filter(Boolean),
          };
        },
        initialProducts ?? [],
      );
      // Point any new-product references in promos at real ids by position is
      // not possible; promos keep the ids they already had.
      void productIds;

      await syncCollection(
        "shipping_options",
        formId,
        shipping.filter((s) => s.name.trim()),
        (s, fid, i) => ({
          form_id: fid,
          name: s.name.trim(),
          description: s.description?.trim() || null,
          price_cents: Math.max(0, s.price_cents),
          sort_order: i,
          is_active: s.is_active,
        }),
        initialShipping ?? [],
      );

      await syncCollection(
        "coupons",
        formId,
        coupons.filter((c) => c.code.trim()),
        (c, fid) => ({
          form_id: fid,
          code: c.code.trim().toUpperCase(),
          name: c.name?.trim() || null,
          campaign_name: c.campaign_name?.trim() || null,
          kind: c.kind,
          value: c.value,
          product_ids: c.product_ids ?? [],
          buy_qty: c.buy_qty ?? null,
          get_qty: c.get_qty ?? null,
          get_percent: c.get_percent ?? null,
          shipping_discount_kind: c.shipping_discount_kind ?? "none",
          shipping_discount_value: c.shipping_discount_value ?? 0,
          min_subtotal_cents: c.min_subtotal_cents,
          min_items: c.min_items ?? null,
          max_uses: c.max_uses,
          per_customer_limit: c.per_customer_limit ?? null,
          first_order_only: c.first_order_only ?? false,
          max_discount_cents: c.max_discount_cents ?? null,
          discount_budget_cents: c.discount_budget_cents ?? null,
          stacking_mode: c.stacking_mode ?? "stackable",
          expires_at: c.expires_at,
          is_active: c.is_active,
        }),
        initialCoupons ?? [],
      );

      await syncCollection(
        "promotions",
        formId,
        promotions.filter((p) => p.name.trim()),
        (p, fid) => ({
          form_id: fid,
          name: p.name.trim(),
          kind: p.kind,
          config: p.config,
          excluded_product_ids: p.excluded_product_ids,
          is_active: p.is_active,
        }),
        initialPromotions ?? [],
      );

      // The save landed: the current state (with the target status) is
      // the new clean baseline for the save-state pill.
      savedSignatureRef.current = docSignature({ ...currentDoc, status: targetStatus });

      if (initialForm) {
        setSavedNote("Saved.");
        setBusy(false);
        router.refresh();
      } else {
        router.push(`/dashboard/forms/${formId}`);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
      setBusy(false);
    }
  }

  /**
   * Preview (P0-1): serialize the CURRENT builder state (unsaved edits
   * included, which the reference product's saved-only preview cannot do) into a
   * localStorage snapshot and open the preview route in a new tab. The
   * preview page falls back to the saved DB state when the snapshot is
   * missing, stale, or was taken against an older save (lib/preview.ts).
   * Draft rows are normalized the way onSave writes them (blank names
   * dropped, cover image synced, ids synthesized for unsaved rows) and
   * inactive rows are filtered out, matching the public page.
   */
  function openPreview() {
    if (!initialForm) return;
    const form: BoothForm = {
      ...initialForm,
      title: title.trim() || initialForm.title,
      slug: slugify(slug || title) || initialForm.slug,
      description: description.trim() || null,
      status,
      blocks,
      theme,
      settings,
    };
    const snapshot: PreviewSnapshot = {
      version: 1,
      saved_at: Date.now(),
      base_updated_at: initialForm.updated_at,
      form,
      products: products
        .filter((p) => p.name.trim() && p.is_active)
        .map((p, i) => {
          const imgs = (p.image_urls ?? []).map((u) => u.trim()).filter(Boolean);
          const cover = imgs[0] ?? (p.image_url?.trim() || null);
          return {
            ...p,
            id: p.id ?? `preview-product-${i}`,
            form_id: initialForm.id,
            name: p.name.trim(),
            description: p.description?.trim() || null,
            image_url: cover,
            image_urls: imgs.length ? imgs : cover ? [cover] : [],
            label: p.label?.trim() || null,
            category: p.category?.trim() || null,
            price_cents: Math.max(0, p.price_cents),
            sort_order: i,
          };
        }),
      shipping_options: shipping
        .filter((s) => s.name.trim() && s.is_active)
        .map((s, i) => ({
          ...s,
          id: s.id ?? `preview-shipping-${i}`,
          form_id: initialForm.id,
          name: s.name.trim(),
          description: s.description?.trim() || null,
          price_cents: Math.max(0, s.price_cents),
          sort_order: i,
        })),
      promotions: promotions
        .filter((p) => p.name.trim() && p.is_active)
        .map((p, i) => ({
          ...p,
          id: p.id ?? `preview-promo-${i}`,
          form_id: initialForm.id,
          name: p.name.trim(),
        })),
    };
    writePreviewSnapshot(snapshot);
    window.open(`/preview/${initialForm.id}`, "_blank");
  }

  /**
   * Danger-zone delete: the server route verifies ownership (a
   * collaborator cannot delete), cleans up the booth's stored buyer
   * files, and deletes the form row (child tables cascade). Success
   * lands back on the dashboard, where the booth is gone.
   */
  async function onDeleteBooth() {
    if (!initialForm) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/forms/${initialForm.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Delete failed.");
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
      setBusy(false);
    }
  }

  async function onDuplicate() {
    if (!initialForm) return;
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    setBusy(true);
    try {
      const newSlug = slugify(`${initialForm.slug}-copy`);
      const { data: form, error } = await supabase
        .from("forms")
        .insert({
          owner_id: userId,
          slug: newSlug,
          title: `${initialForm.title} (copy)`,
          description: initialForm.description,
          status: "draft",
          blocks: initialForm.blocks,
          theme: initialForm.theme,
          settings: initialForm.settings,
        })
        .select("id")
        .single();
      if (error) throw error;
      const newId = form.id as string;
      const copyRows = async (table: string, rows: Record<string, unknown>[]) => {
        if (!rows.length) return;
        const cleaned = rows.map((r) => {
          const { id: _id, created_at: _c, ...rest } = r;
          return { ...rest, form_id: newId };
        });
        const { error } = await supabase.from(table).insert(cleaned);
        if (error) throw error;
      };
      const [p, s, c, pr] = await Promise.all([
        supabase.from("products").select("*").eq("form_id", initialForm.id),
        supabase.from("shipping_options").select("*").eq("form_id", initialForm.id),
        supabase.from("coupons").select("*").eq("form_id", initialForm.id),
        supabase.from("promotions").select("*").eq("form_id", initialForm.id),
      ]);
      await copyRows("products", (p.data ?? []) as Record<string, unknown>[]);
      await copyRows("shipping_options", (s.data ?? []) as Record<string, unknown>[]);
      await copyRows(
        "coupons",
        ((c.data ?? []) as Record<string, unknown>[]).map((r) => ({
          ...r,
          uses: 0,
          budget_used_cents: 0,
        })),
      );
      await copyRows("promotions", (pr.data ?? []) as Record<string, unknown>[]);
      router.push(`/dashboard/forms/${newId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Duplicate failed.");
      setBusy(false);
    }
  }

  async function invite() {
    if (!initialForm || !inviteEmail.includes("@")) return;
    const res = await fetch("/api/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ form_id: initialForm.id, email: inviteEmail }),
    });
    const data = (await res.json()) as CollaboratorRow & { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Invite failed.");
      return;
    }
    setCollaborators((cs) => [...cs.filter((c) => c.invited_email !== data.invited_email), data]);
    setInviteEmail("");
  }

  async function uninvite(email: string) {
    if (!initialForm) return;
    await fetch("/api/share", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ form_id: initialForm.id, email }),
    });
    setCollaborators((cs) => cs.filter((c) => c.invited_email !== email));
  }

  const publicUrl = initialForm ? `/f/${slug}` : null;
  const effectiveLayout = productLayout({ settings });

  return (
    <div className="space-y-8">
      <div className="sticky top-0 z-30 flex flex-wrap items-center gap-3 rounded-xl bg-white/95 p-3 shadow-sm backdrop-blur">
        <SaveStatePill state={busy ? "saving" : dirty ? "dirty" : "saved"} />
        <span className="text-xs text-neutral-500">
          Changes are saved only when you click Save changes.
        </span>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={onUndo}
            disabled={busy || historyDepth === 0}
            title={
              busy && historyDepth > 0
                ? "Resolve Save before using editor Undo"
                : "Undo the last edit"
            }
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-50"
          >
            ↶ Undo
          </button>
          <button
            onClick={() => onSave()}
            disabled={busy || !dirty}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy ? "Saving…" : initialForm ? "Save changes" : "Create form (draft)"}
          </button>
        </div>
      </div>

      {saveIssues.length > 0 && (
        <div ref={alertRef} className="scroll-mt-28">
          <SaveIssuesAlert groups={saveIssues} onJump={jumpToSection} />
        </div>
      )}
      {error && !saveIssues.length && (
        <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>
      )}
      {toast && (
        <div className="fixed right-4 top-4 z-50 rounded-lg bg-sky-100 px-4 py-2 text-sm font-medium text-sky-900 shadow">
          {toast}
        </div>
      )}

      <section id="builder-form-details" className={`${sectionCls} scroll-mt-28`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Form details</h2>
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              status === "published"
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {status === "published" ? "Published" : "Draft"}
          </span>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={labelCls}>
            Title
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }}
              className={inputCls}
              placeholder="December group buy"
            />
          </label>
          <label className={labelCls}>
            Link slug (your form lives at /f/&lt;slug&gt;)
            <input
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugTouched(true);
              }}
              className={inputCls}
              placeholder="december-group-buy"
            />
          </label>
        </div>
        <div className="mt-4">
          <p className={labelCls}>Product layout</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setSettings({ ...settings, product_layout: "list", mode: "group_buy" })}
              className={`rounded-lg border p-3 text-left ${
                effectiveLayout === "list"
                  ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                  : "border-neutral-300 hover:bg-neutral-50"
              }`}
            >
              <span className="block text-sm font-semibold">List (order sheet)</span>
              <span className="mt-0.5 block text-xs text-neutral-500">
                One stacked list: buyers step quantities up and down and place one order. The classic group-buy sheet.
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSettings({ ...settings, product_layout: "store", mode: "storefront" })}
              className={`rounded-lg border p-3 text-left ${
                effectiveLayout === "store"
                  ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                  : "border-neutral-300 hover:bg-neutral-50"
              }`}
            >
              <span className="block text-sm font-semibold">Store</span>
              <span className="mt-0.5 block text-xs text-neutral-500">
                A browsable store: category filters, search, product pages, and a cart buyers fill while browsing.
              </span>
            </button>
          </div>
          <p className="mt-2 text-xs text-neutral-500">
            One booth model: blocks, products, payments, coupons, sales, and the MOQ all work
            the same in both layouts. This only changes how the products area is presented,
            so a group buy is just a booth built with the standard tools below.
          </p>
        </div>
        <div className="mt-4">
          <p className={labelCls}>Store catalog layout</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setSettings({ ...settings, store_layout: "stacked" })}
              className={`rounded-lg border p-3 text-left ${
                settings.store_layout !== "grid"
                  ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                  : "border-neutral-300 hover:bg-neutral-50"
              }`}
            >
              <span className="block text-sm font-semibold">Stacked list</span>
              <span className="mt-0.5 block text-xs text-neutral-500">
                One wide card per product, flowing down the page. The reference look.
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSettings({ ...settings, store_layout: "grid" })}
              className={`rounded-lg border p-3 text-left ${
                settings.store_layout === "grid"
                  ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                  : "border-neutral-300 hover:bg-neutral-50"
              }`}
            >
              <span className="block text-sm font-semibold">Grid</span>
              <span className="mt-0.5 block text-xs text-neutral-500">
                Products in a multi-column grid of tiles, two or three across.
              </span>
            </button>
          </div>
          <p className="mt-2 text-xs text-neutral-500">
            Applies when the product layout is Store.
          </p>
        </div>
        <label className={`${labelCls} mt-4`}>
          Description (shown under the header)
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            className={inputCls}
            placeholder="Closes Friday at midnight."
          />
        </label>
        {publicUrl && status === "published" && (
          <p className="mt-3 text-sm text-neutral-600">
            Live at{" "}
            <a href={publicUrl} target="_blank" rel="noreferrer" className="font-medium text-emerald-700 underline">
              {publicUrl}
            </a>
          </p>
        )}
        {initialForm && status === "published" && (
          <p className="mt-1 text-sm text-neutral-600">
            This booth also appears on your booth index at{" "}
            <a href={`/store/${initialForm.owner_id}`} target="_blank" rel="noreferrer" className="font-medium text-emerald-700 underline">
              /store/{initialForm.owner_id}
            </a>{" "}
            (lists all your published booths).
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {status === "draft" ? (
            <button onClick={() => onSave("published")} disabled={busy} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
              Save and publish
            </button>
          ) : (
            <button onClick={() => onSave("draft")} disabled={busy} className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-50">
              Unpublish (back to draft)
            </button>
          )}
        </div>
      </section>

      <div id="builder-blocks" className="scroll-mt-28">
        <BlocksEditor
          blocks={blocks}
          setBlocks={setBlocksTracked}
          userId={userId}
          onError={setError}
          savedPayments={savedPayments}
          onSavePaymentToAccount={(m) => void savePaymentToAccount(m)}
        />
      </div>
      <BuilderSection id="builder-products" title="Products" defaultOpen>
        <ProductsEditor
          userId={userId}
          products={products}
          setProducts={setProductsTracked}
          onError={setError}
          display={settings.product_display}
          setDisplay={(product_display) => setSettings({ ...settings, product_display })}
        />
      </BuilderSection>
      <BuilderSection id="builder-shipping" title="Shipping">
        <ShippingEditor options={shipping} setOptions={setShippingTracked} />
      </BuilderSection>
      <BuilderSection id="builder-coupons" title="Coupons">
        <CouponsEditor
          coupons={coupons}
          setCoupons={setCouponsTracked}
          products={products}
          allowMultiple={Boolean(settings.allow_multiple_coupons)}
          setAllowMultiple={(b) => setSettings({ ...settings, allow_multiple_coupons: b })}
        />
      </BuilderSection>
      <BuilderSection id="builder-promotions" title="Promotions">
        <PromotionsEditor promotions={promotions} setPromotions={setPromotionsTracked} products={products} />
      </BuilderSection>
      <BuilderSection id="builder-sales" title="Sale">
        <SalesEditor sale={settings.sale} setSale={(sale) => setSettings({ ...settings, sale })} />
      </BuilderSection>
      <BuilderSection id="builder-theme" title="Appearance">
        <ThemeEditor theme={theme} setTheme={setTheme} userId={userId} onError={setError} />
      </BuilderSection>

      <BuilderSection id="builder-settings" title="Settings">
      <section className={sectionCls}>
        <h2 className="font-semibold">Settings</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className={labelCls}>
            Minimum order quantity (MOQ, 0 = none)
            <input
              type="number"
              min="0"
              value={settings.moq}
              onChange={(e) => setSettings({ ...settings, moq: Number(e.target.value) })}
              className={inputCls}
            />
            <span className="mt-1 block text-xs font-normal text-neutral-500">
              Applies in both layouts. The MOQ progress block shows buyers the load bar toward it.
            </span>
          </label>
          <label className={labelCls}>
            Order success message
            <input
              value={settings.success_message ?? ""}
              onChange={(e) => setSettings({ ...settings, success_message: e.target.value })}
              className={inputCls}
              placeholder="Thanks! The organizer will reach out about payment."
            />
          </label>
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={settings.seller_email_notify}
            onChange={(e) => setSettings({ ...settings, seller_email_notify: e.target.checked })}
            className="h-4 w-4"
          />
          Email me on every new order (Telegram pings still apply if connected)
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={Boolean(settings.cover_step)}
            onChange={(e) => setSettings({ ...settings, cover_step: e.target.checked })}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            Two-step form (cover step)
            <span className="mt-0.5 block text-xs font-normal text-neutral-500">
              List-layout forms open on a cover screen (header image, title, description, Next button)
              as Step 1 of 2; the order form is Step 2 with a Back button. Off = the form opens
              directly, as before.
            </span>
          </span>
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={Boolean(settings.request_payment_later)}
            onChange={(e) => setSettings({ ...settings, request_payment_later: e.target.checked })}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            Request payment later
            <span className="mt-0.5 block text-xs font-normal text-neutral-500">
              Let buyers place orders now and request payment later. Buyers can submit
              without the payment proof or transaction ID their method would normally
              require, and the order is marked payment due so you can collect after.
            </span>
          </span>
        </label>
      </section>
      </BuilderSection>

      {initialForm && isOwner && (
        <section className={sectionCls}>
          <h2 className="font-semibold">Share with collaborators</h2>
          <p className="mt-1 text-sm text-neutral-500">
            Collaborators can edit this form and manage its orders. You stay the owner.
          </p>
          <div className="mt-3 flex gap-2">
            <input
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              className={inputCls}
              placeholder="teammate@email.com"
              type="email"
            />
            <button onClick={invite} className={`${addBtnCls} shrink-0`}>
              Invite
            </button>
          </div>
          <ul className="mt-3 divide-y divide-neutral-100">
            {collaborators.map((c) => (
              <li key={c.id} className="flex items-center justify-between py-2 text-sm">
                <span>
                  {c.invited_email}{" "}
                  <span className="text-neutral-500">
                    ({c.role}
                    {c.user_id ? ", account linked" : ", invite pending signup"})
                  </span>
                </span>
                <button onClick={() => uninvite(c.invited_email)} className="font-medium text-red-600">
                  Remove
                </button>
              </li>
            ))}
            {collaborators.length === 0 && (
              <li className="py-2 text-sm text-neutral-500">Not shared with anyone.</li>
            )}
          </ul>
        </section>
      )}

      {initialForm && isOwner && (
        <section className="rounded-xl border border-red-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-red-700">Danger zone</h2>
          <p className="mt-1 text-sm text-neutral-600">
            Deleting this booth permanently deletes its products, orders, coupons, and
            settings. This cannot be undone.
          </p>
          {dangerConfirm ? (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3">
              <p className="text-sm text-red-900">
                Delete <strong>{title || initialForm.title}</strong>? Its products, orders,
                and settings are permanently deleted. This cannot be undone.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void onDeleteBooth()}
                  disabled={busy}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {busy ? "Deleting…" : "Delete permanently"}
                </button>
                <button
                  type="button"
                  onClick={() => setDangerConfirm(false)}
                  disabled={busy}
                  className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setDangerConfirm(true)}
              className="mt-3 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"
            >
              Delete this booth
            </button>
          )}
        </section>
      )}

      {savedNote && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{savedNote}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => onSave()}
          disabled={busy || !dirty}
          className="rounded-xl bg-emerald-600 px-5 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {busy ? "Saving…" : initialForm ? "Save changes" : "Create form (draft)"}
        </button>
        {initialForm ? (
          <button
            onClick={openPreview}
            className="rounded-xl border border-neutral-300 px-4 py-2.5 text-sm font-semibold hover:bg-neutral-100"
          >
            Preview
          </button>
        ) : (
          <button
            disabled
            title="Save the form first to preview it."
            className="rounded-xl border border-neutral-300 px-4 py-2.5 text-sm font-semibold opacity-50"
          >
            Preview
          </button>
        )}
        {initialForm && (
          <button onClick={onDuplicate} disabled={busy} className="rounded-xl border border-neutral-300 px-4 py-2.5 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-50">
            Duplicate form
          </button>
        )}
      </div>
    </div>
  );
}
