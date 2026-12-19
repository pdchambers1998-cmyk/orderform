"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabase/client";
import {
  type CouponDraft,
  type ProductDraft,
  type PromoDraft,
  type ShippingDraft,
} from "@/components/builder-editors";
import {
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  SINGLETON_BLOCKS,
  isSavedPaymentDuplicate,
  slugify,
  uid,
  type Block,
  type BlockType,
  type Coupon,
  type BoothForm,
  type FormSettings,
  type FormTheme,
  type PaymentMethod,
  type Product,
  type Promotion,
  type ShippingOption,
} from "@/lib/types";
import {
  blankBlocks,
  makeBlock,
  standardBlocks,
} from "@/lib/builder-model";
import { useBuilderDrag } from "@/components/builder/drag";
import BuilderRail from "@/components/builder/BuilderRail";
import BuilderCanvas from "@/components/builder/BuilderCanvas";
import BuilderPanels, { type PanelCtx } from "@/components/builder/BuilderPanels";
import BuilderAppearance from "@/components/builder/BuilderAppearance";
import BuilderSettings, { type SettingsCtx } from "@/components/builder/BuilderSettings";
import BuilderPublish from "@/components/builder/BuilderPublish";
import type { PreviewCtx } from "@/components/builder/BlockPreview";
import { writePreviewSnapshot, type PreviewSnapshot } from "@/lib/preview";
import { validateFormSave, type SaveIssueGroup } from "@/lib/save-validation";
import { syncCollectionRows, type CollectionStore } from "@/lib/collection-sync";
import { SaveIssuesAlert, SaveStatePill } from "@/components/save-ux";

interface CollaboratorRow {
  id: string;
  invited_email: string;
  user_id: string | null;
  role: string;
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
  const [blocks, setBlocks] = useState<Block[]>(initialForm?.blocks ?? standardBlocks());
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
    clearRedo();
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
    redoRef.current.push({ blocks, products, shipping, coupons, promotions });
    setRedoDepth(redoRef.current.length);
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
  // Replace-semantics sync (lib/collection-sync.ts): the stored set
  // for the form becomes exactly the submitted set, computed against a
  // fresh read of the stored ids, and the persisted ids come back so
  // onSave can write them into the draft state. The old version
  // deleted only rows from the page-load `initial` snapshot and
  // discarded the ids of rows it inserted, so every re-save in a
  // session inserted a fresh copy of every new row (the Vial-N-Go
  // duplication bug, FIXES-VIALNGO.md).
  async function syncCollection<T extends { id?: string }>(
    table: string,
    formId: string,
    drafts: T[],
    toRow: (d: T, formId: string, idx: number) => Record<string, unknown>,
  ): Promise<(string | undefined)[]> {
    const supabase = getBrowserSupabase()!;
    const store: CollectionStore = {
      async listIds(fid) {
        const { data, error } = await supabase
          .from(table)
          .select("id")
          .eq("form_id", fid);
        if (error) throw error;
        return (data ?? []).map((r) => r.id as string);
      },
      async insert(row) {
        const { data, error } = await supabase
          .from(table)
          .insert(row)
          .select("id")
          .single();
        if (error) throw error;
        return data.id as string;
      },
      async update(id, row) {
        const { error } = await supabase.from(table).update(row).eq("id", id);
        if (error) throw error;
      },
      async remove(ids) {
        const { error } = await supabase.from(table).delete().in("id", ids);
        if (error) throw error;
      },
    };
    return syncCollectionRows(store, formId, drafts, toRow);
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
      // Launch-test fix #17: one description. When the booth has a
      // Form Header section, its subheading is the description (the
      // public header renders it first), and the forms.description
      // column is saved as its mirror so the no-header fallback and
      // external readers see the same text.
      const headerBlock = blocks.find((b) => b.type === "form_header");
      const effectiveDescription = headerBlock
        ? (headerBlock.subheading ?? "").trim() || null
        : description.trim() || null;
      const payload = {
        owner_id: initialForm?.owner_id ?? userId,
        slug: finalSlug,
        title: title.trim(),
        description: effectiveDescription,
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

      const namedProducts = products.filter((p) => p.name.trim());
      const productIds = await syncCollection(
        "products",
        formId,
        namedProducts,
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
            // Sold goal (column from
            // migration-2026-12-18-sold-goals.sql, NOT run at build time).
            sold_goal: p.sold_goal ?? null,
          };
        },
      );

      const namedShipping = shipping.filter((s) => s.name.trim());
      const shippingIds = await syncCollection(
        "shipping_options",
        formId,
        namedShipping,
        (s, fid, i) => ({
          form_id: fid,
          name: s.name.trim(),
          description: s.description?.trim() || null,
          price_cents: Math.max(0, s.price_cents),
          sort_order: i,
          is_active: s.is_active,
        }),
      );

      const codedCoupons = coupons.filter((c) => c.code.trim());
      const couponIds = await syncCollection(
        "coupons",
        formId,
        codedCoupons,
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
      );

      const namedPromotions = promotions.filter((p) => p.name.trim());
      const promotionIds = await syncCollection(
        "promotions",
        formId,
        namedPromotions,
        (p, fid) => ({
          form_id: fid,
          name: p.name.trim(),
          kind: p.kind,
          config: p.config,
          excluded_product_ids: p.excluded_product_ids,
          is_active: p.is_active,
        }),
      );

      // Write the persisted ids back into the draft state (Vial-N-Go
      // bug): rows this save inserted now carry their real ids, so the
      // NEXT save updates them in place instead of inserting a second
      // copy. The save-state baseline is taken from the post-save
      // state, ids included, so the pill reads Saved rather than
      // dirty. (Promotions that reference products keep the ids they
      // already had; a brand-new product referenced by a brand-new
      // promo in the same first save is still reconciled by the
      // seller on the next save, as before.)
      let pi = 0;
      const savedProducts = products.map((p) =>
        p.name.trim() ? { ...p, id: productIds[pi++] } : p,
      );
      let si = 0;
      const savedShipping = shipping.map((s) =>
        s.name.trim() ? { ...s, id: shippingIds[si++] } : s,
      );
      let ci = 0;
      const savedCoupons = coupons.map((c) =>
        c.code.trim() ? { ...c, id: couponIds[ci++] } : c,
      );
      let qi = 0;
      const savedPromotions = promotions.map((p) =>
        p.name.trim() ? { ...p, id: promotionIds[qi++] } : p,
      );
      setProducts(savedProducts);
      setShipping(savedShipping);
      setCoupons(savedCoupons);
      setPromotions(savedPromotions);
      savedSignatureRef.current = docSignature({
        ...currentDoc,
        status: targetStatus,
        products: savedProducts,
        shipping: savedShipping,
        coupons: savedCoupons,
        promotions: savedPromotions,
      });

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
    const previewHeader = blocks.find((b) => b.type === "form_header");
    const form: BoothForm = {
      ...initialForm,
      title: title.trim() || initialForm.title,
      slug: slugify(slug || title) || initialForm.slug,
      description: previewHeader
        ? (previewHeader.subheading ?? "").trim() || null
        : description.trim() || null,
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
  const effectiveSlug = slugify(slug || title);

  // ------------------------------------------------------------ builder UI state
  const [tab, setTab] = useState<"build" | "appearance" | "settings" | "publish">("build");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedBlock = blocks.find((b) => b.id === selectedId) ?? null;

  // Redo stack: onUndo moves the current snapshot here; any fresh edit
  // clears it. Snapshots share the undo history's shape.
  const redoRef = useRef<HistorySnapshot[]>([]);
  const [redoDepth, setRedoDepth] = useState(0);
  function clearRedo() {
    redoRef.current = [];
    setRedoDepth(0);
  }
  function onRedo() {
    const snap = redoRef.current.pop();
    if (!snap) return;
    setRedoDepth(redoRef.current.length);
    historyRef.current.push({ blocks, products, shipping, coupons, promotions });
    setHistoryDepth(historyRef.current.length);
    lastHistoryPushRef.current = Date.now();
    setBlocks(snap.blocks);
    setProducts(snap.products);
    setShipping(snap.shipping);
    setCoupons(snap.coupons);
    setPromotions(snap.promotions);
    setToast("Redone");
  }

  function updateBlock(id: string, patch: Partial<Block>) {
    setBlocksTracked(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  }

  // Image uploads for block surfaces (logo, image blocks, image
  // choices): the product-images bucket path the old builder used.
  async function uploadBlockImage(file: File, apply: (url: string) => void) {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const path = `${userId}/block-${uid()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { error: uploadError } = await supabase.storage.from("product-images").upload(path, file);
    if (uploadError) {
      setError(`Image upload failed: ${uploadError.message}`);
      return;
    }
    const { data } = supabase.storage.from("product-images").getPublicUrl(path);
    apply(data.publicUrl);
  }

  // Rail click-to-add: an in-use section is selected by the rail
  // itself; a fresh block lands after the selected block, else at the
  // end of the last page.
  function addBlockFromRail(type: BlockType) {
    if (
      (SINGLETON_BLOCKS as string[]).includes(type) &&
      blocks.some((b) => b.type === type)
    ) {
      const existing = blocks.find((b) => b.type === type);
      if (existing) setSelectedId(existing.id);
      return;
    }
    const base = makeBlock(type);
    const sel = selectedId ? blocks.findIndex((b) => b.id === selectedId) : -1;
    const next = [...blocks];
    next.splice(sel >= 0 ? sel + 1 : blocks.length, 0, base);
    setBlocksTracked(next);
    setSelectedId(base.id);
  }

  const drag = useBuilderDrag({
    blocks,
    setBlocks: setBlocksTracked,
    onSelect: setSelectedId,
  });

  // Order-notes placement mirrors the public renderers (Address panel).
  const addressBlockForNotes = blocks.find((b) => b.type === "address");
  const notesPlacement: "customer_info" | "address" | "none" =
    addressBlockForNotes && addressBlockForNotes.show_order_notes === true
      ? "address"
      : addressBlockForNotes && addressBlockForNotes.show_order_notes === false
        ? "none"
        : "customer_info";

  const previewCtx: PreviewCtx = {
    formTitle: title,
    formDescription: description,
    products,
    shipping,
    settings,
    notesPlacement,
  };

  const panelCtx: PanelCtx = {
    userId,
    blocks,
    updateBlock,
    setBlocks: setBlocksTracked,
    products,
    setProducts: setProductsTracked,
    shipping,
    setShipping: setShippingTracked,
    coupons,
    setCoupons: setCouponsTracked,
    promotions,
    setPromotions: setPromotionsTracked,
    settings,
    setSettings,
    savedPayments,
    onSavePaymentToAccount: (m) => void savePaymentToAccount(m),
    onError: setError,
    uploadImage: uploadBlockImage,
    onClose: () => setSelectedId(null),
  };

  const settingsCtx: SettingsCtx = {
    isNew: !initialForm,
    isOwner,
    title,
    setTitle,
    slug,
    setSlug,
    setSlugTouched,
    description,
    setDescription,
    status,
    onSave: (s) => void onSave(s),
    busy,
    settings,
    setSettings,
    blocks,
    setBlocks: setBlocksTracked,
    publicUrl: status === "published" || initialForm ? publicUrl : null,
    collaborators,
    inviteEmail,
    setInviteEmail,
    onInvite: () => void invite(),
    onUninvite: (email) => void uninvite(email),
    onDuplicate: () => void onDuplicate(),
    onDeleteBooth: () => void onDeleteBooth(),
  };

  function jumpToIssues(anchor: string) {
    if (anchor === "builder-form-details") {
      setTab("settings");
      return;
    }
    setTab("build");
    if (anchor === "builder-products" || anchor === "builder-sales") {
      const p = blocks.find((b) => b.type === "products");
      if (p) setSelectedId(p.id);
    } else if (anchor === "builder-coupons") {
      const c = blocks.find((b) => b.type === "coupon");
      if (c) setSelectedId(c.id);
    }
  }

  const tabBtn = (key: typeof tab, label: string) => (
    <button
      key={key}
      type="button"
      onClick={() => setTab(key)}
      className={`rounded-lg px-4 py-2 text-sm font-bold tracking-wide ${
        tab === key ? "bg-neutral-900 text-white" : "text-neutral-500 hover:bg-neutral-100"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div>
      {/* Top bar (reference §1): back, title, save state, undo/redo, preview, save. */}
      <div className="sticky top-0 z-30 rounded-xl bg-white/95 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center gap-3 p-3">
          <Link
            href="/dashboard"
            className="rounded-lg border border-neutral-300 px-2.5 py-2 text-sm font-semibold hover:bg-neutral-100"
            aria-label="Back to dashboard"
          >
            ←
          </Link>
          <input
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (!slugTouched) setSlug(slugify(e.target.value));
            }}
            placeholder="Untitled booth"
            className="min-w-0 flex-1 rounded-lg border border-transparent px-2 py-1.5 text-lg font-bold hover:border-neutral-200 focus:border-neutral-300 focus:outline-none"
            aria-label="Booth title"
          />
          <SaveStatePill state={busy ? "saving" : dirty ? "dirty" : "saved"} />
          <button
            onClick={onUndo}
            disabled={busy || historyDepth === 0}
            title="Undo the last edit"
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-50"
          >
            ↶ Undo
          </button>
          <button
            onClick={onRedo}
            disabled={busy || redoDepth === 0}
            title="Redo"
            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-50"
          >
            ↷ Redo
          </button>
          {initialForm ? (
            <button
              onClick={openPreview}
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-100"
            >
              Preview
            </button>
          ) : (
            <button
              disabled
              title="Save the form first to preview it."
              aria-label="Preview (save the form first to preview it)"
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold opacity-50"
            >
              Preview (save first)
            </button>
          )}
          <button
            onClick={() => onSave()}
            disabled={busy || !dirty}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy ? "Saving…" : initialForm ? "Save changes" : "Create form (draft)"}
          </button>
        </div>
        <div className="flex gap-1 border-t border-neutral-100 px-3 py-2">
          {tabBtn("build", "BUILD")}
          {tabBtn("appearance", "APPEARANCE")}
          {tabBtn("settings", "SETTINGS")}
          {tabBtn("publish", "PUBLISH")}
        </div>
      </div>

      {saveIssues.length > 0 && (
        <div ref={alertRef} className="mt-4 scroll-mt-28">
          <SaveIssuesAlert groups={saveIssues} onJump={jumpToIssues} />
        </div>
      )}
      {error && !saveIssues.length && (
        <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>
      )}
      {savedNote && (
        <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{savedNote}</p>
      )}
      {toast && (
        <div className="fixed right-4 top-4 z-50 rounded-lg bg-sky-100 px-4 py-2 text-sm font-medium text-sky-900 shadow">
          {toast}
        </div>
      )}

      {tab === "build" && (
        <div className="mt-4">
          {!initialForm && (
            <div className="mb-4 rounded-xl bg-white p-4 shadow-sm">
              <p className="font-semibold">Start from a template</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setBlocksTracked(standardBlocks())}
                  className="rounded-lg border border-emerald-600 bg-emerald-50 p-3 text-left ring-1 ring-emerald-600"
                >
                  <span className="block text-sm font-semibold">Standard</span>
                  <span className="mt-0.5 block text-xs text-neutral-500">
                    Form Header, Products, Name &amp; Email, Address, Payment Info, and
                    Payment Proof. The default starting point.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setBlocksTracked(blankBlocks())}
                  className="rounded-lg border border-neutral-300 p-3 text-left hover:bg-neutral-50"
                >
                  <span className="block text-sm font-semibold">Blank</span>
                  <span className="mt-0.5 block text-xs text-neutral-500">
                    Just a Form Header and Products. Build the rest yourself.
                  </span>
                </button>
              </div>
              <p className="mt-2 text-xs text-neutral-500">
                Picking a template replaces the canvas blocks; it is undoable until you
                save.
              </p>
            </div>
          )}
          <div className="grid items-start gap-4 xl:grid-cols-[250px_minmax(0,1fr)_360px]">
            <BuilderRail
              blocks={blocks}
              drag={drag}
              onSelectBlock={setSelectedId}
              onAddBlock={addBlockFromRail}
            />
            <BuilderCanvas
              blocks={blocks}
              setBlocks={setBlocksTracked}
              drag={drag}
              selectedId={selectedId}
              onSelect={setSelectedId}
              updateBlock={updateBlock}
              previewCtx={previewCtx}
            />
            <div>
              {selectedBlock ? (
                <BuilderPanels key={selectedBlock.id} block={selectedBlock} ctx={panelCtx} />
              ) : (
                <div className="rounded-xl bg-white p-4 text-sm text-neutral-500 shadow-sm lg:sticky lg:top-24">
                  Select a card on the canvas (or a section in the Form Elements panel) to
                  edit its settings here.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "appearance" && (
        <div className="mt-4">
          <BuilderAppearance
            theme={theme}
            setTheme={setTheme}
            settings={settings}
            setSettings={setSettings}
            userId={userId}
            onError={setError}
            selectedBlock={selectedBlock}
            updateBlock={updateBlock}
          />
        </div>
      )}

      {tab === "settings" && (
        <div className="mt-4">
          <BuilderSettings ctx={settingsCtx} />
        </div>
      )}

      {tab === "publish" && (
        <div className="mt-4">
          <BuilderPublish
            slug={effectiveSlug}
            title={title || "Untitled booth"}
            status={status}
            isNew={!initialForm}
          />
        </div>
      )}
    </div>
  );
}
