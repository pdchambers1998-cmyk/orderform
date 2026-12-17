import { childCollection } from "@/lib/api-crud";

const crud = childCollection("promotions", (b, formId) => ({
  form_id: formId,
  ...(b.name !== undefined ? { name: String(b.name) } : {}),
  ...(b.kind !== undefined ? { kind: String(b.kind) } : {}),
  ...(b.config !== undefined ? { config: b.config as object } : {}),
  ...(b.excluded_product_ids !== undefined
    ? { excluded_product_ids: b.excluded_product_ids }
    : {}),
  ...(b.is_active !== undefined ? { is_active: Boolean(b.is_active) } : {}),
}));

type Ctx = { params: Promise<{ id: string; prid: string }> };
export async function PATCH(req: Request, ctx: Ctx) {
  const { id, prid } = await ctx.params;
  return crud.update(req, id, prid);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { id, prid } = await ctx.params;
  return crud.remove(req, id, prid);
}
