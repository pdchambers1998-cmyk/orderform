import { authenticateApiKey, formAccessRole } from "@/lib/api-auth";
import { apiError, apiOk, readJson } from "@/lib/api-helpers";

type Ctx = { params: Promise<{ id: string; oid: string }> };
const STATUSES = ["new", "paid", "shipped", "done", "cancelled"];

// GET /api/v1/forms/:id/orders/:oid
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id, oid } = await ctx.params;
  if (!(await formAccessRole(auth.admin, auth.userId, id)))
    return apiError(404, "Form not found.");
  const { data } = await auth.admin
    .from("submissions")
    .select("*, items:submission_items(*)")
    .eq("id", oid)
    .eq("form_id", id)
    .single();
  if (!data) return apiError(404, "Order not found.");
  return apiOk(data);
}

// PATCH /api/v1/forms/:id/orders/:oid - update status.
export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id, oid } = await ctx.params;
  if (!(await formAccessRole(auth.admin, auth.userId, id)))
    return apiError(404, "Form not found.");
  const body = await readJson(req);
  const patch: Record<string, unknown> = {};
  if (typeof body.status === "string" && STATUSES.includes(body.status))
    patch.status = body.status;
  if (Object.keys(patch).length === 0) return apiError(400, "Nothing to update.");
  const { data, error } = await auth.admin
    .from("submissions")
    .update(patch)
    .eq("id", oid)
    .eq("form_id", id)
    .select("*, items:submission_items(*)")
    .single();
  if (error) return apiError(400, error.message);
  return apiOk(data);
}
