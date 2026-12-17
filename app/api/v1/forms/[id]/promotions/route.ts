import { childCollection } from "@/lib/api-crud";

const crud = childCollection("promotions", (b, formId) => ({
  form_id: formId,
  name: String(b.name ?? "Promotion"),
  kind: String(b.kind ?? "product_percent"),
  config: (b.config as object) ?? {},
  excluded_product_ids: Array.isArray(b.excluded_product_ids) ? b.excluded_product_ids : [],
  is_active: b.is_active !== false,
}));

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return crud.list(req, (await ctx.params).id);
}
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return crud.create(req, (await ctx.params).id);
}
