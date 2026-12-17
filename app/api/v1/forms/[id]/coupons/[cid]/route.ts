import { childCollection } from "@/lib/api-crud";

const crud = childCollection("coupons", (b, formId) => ({
  form_id: formId,
  ...(b.code !== undefined ? { code: String(b.code).toUpperCase() } : {}),
  ...(b.kind !== undefined ? { kind: b.kind === "fixed" ? "fixed" : "percent" } : {}),
  ...(b.value !== undefined ? { value: Number(b.value) } : {}),
  ...(b.min_subtotal_cents !== undefined ? { min_subtotal_cents: b.min_subtotal_cents as number } : {}),
  ...(b.max_uses !== undefined ? { max_uses: b.max_uses as number } : {}),
  ...(b.expires_at !== undefined ? { expires_at: b.expires_at as string } : {}),
  ...(b.is_active !== undefined ? { is_active: Boolean(b.is_active) } : {}),
}));

type Ctx = { params: Promise<{ id: string; cid: string }> };
export async function PATCH(req: Request, ctx: Ctx) {
  const { id, cid } = await ctx.params;
  return crud.update(req, id, cid);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { id, cid } = await ctx.params;
  return crud.remove(req, id, cid);
}
