import { childCollection } from "@/lib/api-crud";

const crud = childCollection("products", (b, formId) => ({
  form_id: formId,
  name: String(b.name ?? "Product"),
  description: (b.description as string) ?? null,
  image_url: (b.image_url as string) ?? null,
  image_urls: Array.isArray(b.image_urls) ? b.image_urls : [],
  label: (b.label as string) ?? null,
  category: (b.category as string) ?? null,
  price_cents: Number(b.price_cents ?? 0),
  compare_at_cents: (b.compare_at_cents as number) ?? null,
  sale_price_cents: (b.sale_price_cents as number) ?? null,
  sale_ends_at: (b.sale_ends_at as string) ?? null,
  variants: Array.isArray(b.variants) ? b.variants : [],
  pricing_tiers: Array.isArray(b.pricing_tiers) ? b.pricing_tiers : [],
  stock_quantity: (b.stock_quantity as number) ?? null,
  sort_order: Number(b.sort_order ?? 0),
  is_active: b.is_active !== false,
}));

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return crud.list(req, (await ctx.params).id);
}
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return crud.create(req, (await ctx.params).id);
}
