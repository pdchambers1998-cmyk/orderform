import { childCollection } from "@/lib/api-crud";

const crud = childCollection("products", (b, formId) => ({
  form_id: formId,
  ...(b.name !== undefined ? { name: String(b.name) } : {}),
  ...(b.description !== undefined ? { description: b.description as string } : {}),
  ...(b.image_url !== undefined ? { image_url: b.image_url as string } : {}),
  ...(b.image_urls !== undefined ? { image_urls: b.image_urls } : {}),
  ...(b.label !== undefined ? { label: b.label as string } : {}),
  ...(b.category !== undefined ? { category: b.category as string } : {}),
  ...(b.price_cents !== undefined ? { price_cents: Number(b.price_cents) } : {}),
  ...(b.compare_at_cents !== undefined ? { compare_at_cents: b.compare_at_cents as number } : {}),
  ...(b.sale_price_cents !== undefined ? { sale_price_cents: b.sale_price_cents as number } : {}),
  ...(b.sale_ends_at !== undefined ? { sale_ends_at: b.sale_ends_at as string } : {}),
  ...(b.variants !== undefined ? { variants: b.variants } : {}),
  ...(b.pricing_tiers !== undefined ? { pricing_tiers: b.pricing_tiers } : {}),
  ...(b.stock_quantity !== undefined ? { stock_quantity: b.stock_quantity as number } : {}),
  ...(b.sort_order !== undefined ? { sort_order: Number(b.sort_order) } : {}),
  ...(b.is_active !== undefined ? { is_active: Boolean(b.is_active) } : {}),
}));

type Ctx = { params: Promise<{ id: string; pid: string }> };
export async function PATCH(req: Request, ctx: Ctx) {
  const { id, pid } = await ctx.params;
  return crud.update(req, id, pid);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { id, pid } = await ctx.params;
  return crud.remove(req, id, pid);
}
