import { authenticateApiKey, formAccessRole } from "@/lib/api-auth";
import { apiError, apiOk, readJson } from "@/lib/api-helpers";
import { slugify } from "@/lib/types";

// POST /api/v1/forms/:id/duplicate - deep-copy a form (products, shipping,
// coupons, promotions) as a new draft owned by the caller.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  const role = await formAccessRole(auth.admin, auth.userId, id);
  if (!role) return apiError(404, "Form not found.");
  const body = await readJson(req);

  const { data: src } = await auth.admin.from("forms").select("*").eq("id", id).single();
  if (!src) return apiError(404, "Form not found.");

  const newSlug = slugify(String(body.slug ?? `${src.slug}-copy`));
  const { data: form, error } = await auth.admin
    .from("forms")
    .insert({
      owner_id: auth.userId,
      slug: newSlug,
      title: String(body.title ?? `${src.title} (copy)`),
      description: src.description,
      status: "draft",
      blocks: src.blocks,
      theme: src.theme,
      settings: src.settings,
    })
    .select("*")
    .single();
  if (error || !form) return apiError(400, error?.message ?? "Duplicate failed.");
  const newId = form.id as string;

  const strip = (rows: Record<string, unknown>[]) =>
    rows.map((r) => {
      const { id: _id, created_at: _c, ...rest } = r;
      return { ...rest, form_id: newId };
    });

  const [products, shipping, coupons, promotions] = await Promise.all([
    auth.admin.from("products").select("*").eq("form_id", id),
    auth.admin.from("shipping_options").select("*").eq("form_id", id),
    auth.admin.from("coupons").select("*").eq("form_id", id),
    auth.admin.from("promotions").select("*").eq("form_id", id),
  ]);
  if (products.data?.length)
    await auth.admin.from("products").insert(strip(products.data as Record<string, unknown>[]));
  if (shipping.data?.length)
    await auth.admin
      .from("shipping_options")
      .insert(strip(shipping.data as Record<string, unknown>[]));
  if (coupons.data?.length)
    await auth.admin
      .from("coupons")
      .insert(
        strip(coupons.data as Record<string, unknown>[]).map((c) => ({ ...c, uses: 0 })),
      );
  if (promotions.data?.length)
    await auth.admin
      .from("promotions")
      .insert(strip(promotions.data as Record<string, unknown>[]));

  return apiOk(form, 201);
}
