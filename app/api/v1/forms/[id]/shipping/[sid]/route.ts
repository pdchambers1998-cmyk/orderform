import { childCollection } from "@/lib/api-crud";

const crud = childCollection("shipping_options", (b, formId) => ({
  form_id: formId,
  ...(b.name !== undefined ? { name: String(b.name) } : {}),
  ...(b.description !== undefined ? { description: b.description as string } : {}),
  ...(b.price_cents !== undefined ? { price_cents: Number(b.price_cents) } : {}),
  ...(b.sort_order !== undefined ? { sort_order: Number(b.sort_order) } : {}),
  ...(b.is_active !== undefined ? { is_active: Boolean(b.is_active) } : {}),
}));

type Ctx = { params: Promise<{ id: string; sid: string }> };
export async function PATCH(req: Request, ctx: Ctx) {
  const { id, sid } = await ctx.params;
  return crud.update(req, id, sid);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { id, sid } = await ctx.params;
  return crud.remove(req, id, sid);
}
