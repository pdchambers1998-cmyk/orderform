import { childCollection } from "@/lib/api-crud";

const crud = childCollection("coupons", (b, formId) => ({
  form_id: formId,
  code: String(b.code ?? "").toUpperCase(),
  kind: b.kind === "fixed" ? "fixed" : "percent",
  value: Number(b.value ?? 0),
  min_subtotal_cents: (b.min_subtotal_cents as number) ?? null,
  max_uses: (b.max_uses as number) ?? null,
  expires_at: (b.expires_at as string) ?? null,
  is_active: b.is_active !== false,
}));

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return crud.list(req, (await ctx.params).id);
}
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return crud.create(req, (await ctx.params).id);
}
