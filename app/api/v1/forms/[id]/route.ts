import { authenticateApiKey, formAccessRole } from "@/lib/api-auth";
import { apiError, apiOk, readJson } from "@/lib/api-helpers";
import { slugify } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

async function loadFullForm(admin: import("@supabase/supabase-js").SupabaseClient, id: string) {
  const { data: form } = await admin.from("forms").select("*").eq("id", id).single();
  if (!form) return null;
  const [products, shipping, coupons, promotions, collaborators] = await Promise.all([
    admin.from("products").select("*").eq("form_id", id).order("sort_order"),
    admin.from("shipping_options").select("*").eq("form_id", id).order("sort_order"),
    admin.from("coupons").select("*").eq("form_id", id),
    admin.from("promotions").select("*").eq("form_id", id),
    admin.from("form_collaborators").select("*").eq("form_id", id),
  ]);
  return {
    ...form,
    products: products.data ?? [],
    shipping_options: shipping.data ?? [],
    coupons: coupons.data ?? [],
    promotions: promotions.data ?? [],
    collaborators: collaborators.data ?? [],
  };
}

// GET /api/v1/forms/:id - full form with products, shipping, coupons, promos.
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  const role = await formAccessRole(auth.admin, auth.userId, id);
  if (!role) return apiError(404, "Form not found.");
  const full = await loadFullForm(auth.admin, id);
  if (!full) return apiError(404, "Form not found.");
  return apiOk({ ...full, role });
}

// PATCH /api/v1/forms/:id - update any of title, slug, description, status,
// blocks, theme, settings.
export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  const role = await formAccessRole(auth.admin, auth.userId, id);
  if (!role) return apiError(404, "Form not found.");
  const body = await readJson(req);
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.title === "string") patch.title = body.title;
  if (typeof body.slug === "string") patch.slug = slugify(body.slug);
  if (body.description !== undefined) patch.description = body.description;
  if (body.status === "draft" || body.status === "published") patch.status = body.status;
  if (Array.isArray(body.blocks)) patch.blocks = body.blocks;
  if (body.theme && typeof body.theme === "object") patch.theme = body.theme;
  if (body.settings && typeof body.settings === "object") patch.settings = body.settings;
  // product_layout may also arrive as a top-level field: merge it into
  // the settings being written (or the stored settings when the caller
  // did not send a settings object).
  if (body.product_layout === "list" || body.product_layout === "store") {
    if (patch.settings && typeof patch.settings === "object") {
      patch.settings = { ...(patch.settings as object), product_layout: body.product_layout };
    } else {
      const { data: current } = await auth.admin
        .from("forms")
        .select("settings")
        .eq("id", id)
        .single();
      patch.settings = {
        ...((current?.settings as object) ?? {}),
        product_layout: body.product_layout,
      };
    }
  }
  const { data, error } = await auth.admin
    .from("forms")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) return apiError(400, error.message);
  return apiOk(data);
}

// DELETE /api/v1/forms/:id - owner only.
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  const role = await formAccessRole(auth.admin, auth.userId, id);
  if (!role) return apiError(404, "Form not found.");
  if (role !== "owner") return apiError(403, "Only the form owner can delete it.");
  const { error } = await auth.admin.from("forms").delete().eq("id", id);
  if (error) return apiError(400, error.message);
  return apiOk({ deleted: true });
}
