import { childCollection } from "@/lib/api-crud";

const crud = childCollection("shipping_options", (b, formId) => ({
  form_id: formId,
  name: String(b.name ?? "Shipping"),
  description: (b.description as string) ?? null,
  price_cents: Number(b.price_cents ?? 0),
  sort_order: Number(b.sort_order ?? 0),
  is_active: b.is_active !== false,
}));

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return crud.list(req, (await ctx.params).id);
}
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return crud.create(req, (await ctx.params).id);
}
