import { authenticateApiKey } from "@/lib/api-auth";
import { apiError, apiOk, pagination, readJson } from "@/lib/api-helpers";
import { DEFAULT_SETTINGS, DEFAULT_THEME, defaultBlocks, slugify, type BoothForm, type ProductLayout } from "@/lib/types";

/** A product_layout value from an API body, or null when absent/invalid. */
function bodyProductLayout(body: Record<string, unknown>): ProductLayout | null {
  return body.product_layout === "list" || body.product_layout === "store"
    ? body.product_layout
    : null;
}

// GET /api/v1/forms - list own + shared forms. ?status=draft|published, paginated.
export async function GET(req: Request) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { page, perPage, from, to } = pagination(req);
  const status = new URL(req.url).searchParams.get("status");

  const { data: own } = await auth.admin
    .from("forms")
    .select("*")
    .eq("owner_id", auth.userId);
  const { data: collabs } = await auth.admin
    .from("form_collaborators")
    .select("form_id")
    .eq("user_id", auth.userId);
  const sharedIds = (collabs ?? []).map((c) => c.form_id as string);

  let shared: BoothForm[] = [];
  if (sharedIds.length) {
    const { data } = await auth.admin.from("forms").select("*").in("id", sharedIds);
    shared = (data ?? []) as BoothForm[];
  }
  const roleById = new Map<string, "owner" | "collaborator">();
  for (const f of (own ?? []) as BoothForm[]) roleById.set(f.id, "owner");
  for (const f of shared) if (!roleById.has(f.id)) roleById.set(f.id, "collaborator");

  let all = [...((own ?? []) as BoothForm[]), ...shared.filter((f) => !roleById.has(f.id) || true)]
    .filter((f, i, arr) => arr.findIndex((x) => x.id === f.id) === i)
    .map((f) => ({ ...f, role: roleById.get(f.id) ?? "collaborator" }));
  if (status === "draft" || status === "published") {
    all = all.filter((f) => f.status === status);
  }
  all.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  // Order counts
  const ids = all.map((f) => f.id);
  const counts = new Map<string, number>();
  if (ids.length) {
    const { data: subs } = await auth.admin
      .from("submissions")
      .select("form_id")
      .in("form_id", ids);
    for (const s of subs ?? []) counts.set(s.form_id, (counts.get(s.form_id) ?? 0) + 1);
  }

  const total = all.length;
  const slice = all.slice(from, to + 1).map((f) => ({
    ...f,
    order_count: counts.get(f.id) ?? 0,
  }));
  return apiOk({ data: slice, page, per_page: perPage, total });
}

// POST /api/v1/forms - composite create: blocks + products + shipping +
// coupons + promotions + theme + settings in ONE call. Always created as a
// draft unless status: "published" is passed.
export async function POST(req: Request) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const body = await readJson(req);
  const title = String(body.title ?? "").trim();
  if (!title) return apiError(400, "title is required.");
  const slug = slugify(String(body.slug ?? title));
  if (!slug) return apiError(400, "A valid slug is required.");

  // product_layout may arrive inside settings or as a top-level field;
  // the top-level field wins when both are present.
  const settings = { ...DEFAULT_SETTINGS, ...((body.settings as object) ?? {}) } as Record<string, unknown>;
  const layout = bodyProductLayout(body);
  if (layout) settings.product_layout = layout;

  const { data: form, error } = await auth.admin
    .from("forms")
    .insert({
      owner_id: auth.userId,
      slug,
      title,
      description: (body.description as string) ?? null,
      status: body.status === "published" ? "published" : "draft",
      blocks: Array.isArray(body.blocks) ? body.blocks : defaultBlocks(),
      theme: { ...DEFAULT_THEME, ...((body.theme as object) ?? {}) },
      settings,
    })
    .select("*")
    .single();
  if (error || !form) return apiError(400, error?.message ?? "Could not create form.");

  const formId = form.id as string;
  const created: Record<string, unknown> = { form };

  const products = Array.isArray(body.products) ? body.products : [];
  if (products.length) {
    const rows = products.map((p, i) => {
      const r = p as Record<string, unknown>;
      return {
        form_id: formId,
        name: String(r.name ?? "Product"),
        description: (r.description as string) ?? null,
        image_url: (r.image_url as string) ?? null,
        image_urls: Array.isArray(r.image_urls) ? r.image_urls : [],
        label: (r.label as string) ?? null,
        category: (r.category as string) ?? null,
        price_cents: Number(r.price_cents ?? 0),
        compare_at_cents: (r.compare_at_cents as number) ?? null,
        sale_price_cents: (r.sale_price_cents as number) ?? null,
        sale_ends_at: (r.sale_ends_at as string) ?? null,
        variants: Array.isArray(r.variants) ? r.variants : [],
        pricing_tiers: Array.isArray(r.pricing_tiers) ? r.pricing_tiers : [],
        stock_quantity: (r.stock_quantity as number) ?? null,
        sort_order: i,
        is_active: r.is_active !== false,
        // P1-10 product completeness (columns from
        // migration-2026-12-17-products.sql).
        volume_size: (r.volume_size as string) ?? null,
        links: Array.isArray(r.links) ? r.links : [],
        tags: Array.isArray(r.tags) ? r.tags : [],
        // Sold goal (column from migration-2026-12-18-sold-goals.sql).
        sold_goal: (r.sold_goal as number) ?? null,
      };
    });
    const { data } = await auth.admin.from("products").insert(rows).select("*");
    created.products = data ?? [];
  }

  const shipping = Array.isArray(body.shipping_options) ? body.shipping_options : [];
  if (shipping.length) {
    const rows = shipping.map((s, i) => {
      const r = s as Record<string, unknown>;
      return {
        form_id: formId,
        name: String(r.name ?? "Shipping"),
        description: (r.description as string) ?? null,
        price_cents: Number(r.price_cents ?? 0),
        sort_order: i,
        is_active: r.is_active !== false,
      };
    });
    const { data } = await auth.admin.from("shipping_options").insert(rows).select("*");
    created.shipping_options = data ?? [];
  }

  const coupons = Array.isArray(body.coupons) ? body.coupons : [];
  if (coupons.length) {
    const KINDS = [
      "percent", "fixed", "percent_products", "fixed_products",
      "percent_highest", "buy_x_get_y",
    ];
    const rows = coupons.map((c) => {
      const r = c as Record<string, unknown>;
      return {
        form_id: formId,
        code: String(r.code ?? "").toUpperCase(),
        name: (r.name as string) ?? null,
        campaign_name: (r.campaign_name as string) ?? null,
        kind: KINDS.includes(r.kind as string) ? (r.kind as string) : "percent",
        value: Number(r.value ?? 0),
        product_ids: Array.isArray(r.product_ids)
          ? (r.product_ids as unknown[]).map(String)
          : [],
        buy_qty: (r.buy_qty as number) ?? null,
        get_qty: (r.get_qty as number) ?? null,
        get_percent: (r.get_percent as number) ?? null,
        shipping_discount_kind: ["percent", "fixed", "free"].includes(
          r.shipping_discount_kind as string,
        )
          ? (r.shipping_discount_kind as string)
          : "none",
        shipping_discount_value: Number(r.shipping_discount_value ?? 0),
        min_subtotal_cents: (r.min_subtotal_cents as number) ?? null,
        min_items: (r.min_items as number) ?? null,
        max_uses: (r.max_uses as number) ?? null,
        per_customer_limit: (r.per_customer_limit as number) ?? null,
        first_order_only: r.first_order_only === true,
        max_discount_cents: (r.max_discount_cents as number) ?? null,
        discount_budget_cents: (r.discount_budget_cents as number) ?? null,
        stacking_mode: r.stacking_mode === "exclusive" ? "exclusive" : "stackable",
        expires_at: (r.expires_at as string) ?? null,
        is_active: r.is_active !== false,
      };
    });
    const { data } = await auth.admin.from("coupons").insert(rows).select("*");
    created.coupons = data ?? [];
  }

  const promotions = Array.isArray(body.promotions) ? body.promotions : [];
  if (promotions.length) {
    const rows = promotions.map((p) => {
      const r = p as Record<string, unknown>;
      return {
        form_id: formId,
        name: String(r.name ?? "Promotion"),
        kind: String(r.kind ?? "product_percent"),
        config: (r.config as object) ?? {},
        excluded_product_ids: Array.isArray(r.excluded_product_ids)
          ? r.excluded_product_ids
          : [],
        is_active: r.is_active !== false,
      };
    });
    const { data } = await auth.admin.from("promotions").insert(rows).select("*");
    created.promotions = data ?? [];
  }

  return apiOk(created, 201);
}
