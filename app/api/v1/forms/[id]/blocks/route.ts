import { authenticateApiKey, formAccessRole } from "@/lib/api-auth";
import { apiError, apiOk } from "@/lib/api-helpers";
import type { Block } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/v1/forms/:id/blocks - the ordered component (block) list.
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  if (!(await formAccessRole(auth.admin, auth.userId, id)))
    return apiError(404, "Form not found.");
  const { data } = await auth.admin.from("forms").select("blocks").eq("id", id).single();
  return apiOk({ blocks: (data?.blocks ?? []) as Block[] });
}

// PUT /api/v1/forms/:id/blocks - replace the whole ordered block list.
export async function PUT(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  if (!(await formAccessRole(auth.admin, auth.userId, id)))
    return apiError(404, "Form not found.");
  let body: { blocks?: unknown };
  try {
    body = (await req.json()) as { blocks?: unknown };
  } catch {
    return apiError(400, "Invalid JSON.");
  }
  if (!Array.isArray(body.blocks)) return apiError(400, "blocks must be an array.");
  const { data, error } = await auth.admin
    .from("forms")
    .update({ blocks: body.blocks, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("blocks")
    .single();
  if (error) return apiError(400, error.message);
  return apiOk(data);
}
