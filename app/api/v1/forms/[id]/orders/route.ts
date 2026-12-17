import { authenticateApiKey, formAccessRole } from "@/lib/api-auth";
import { apiError, apiOk, pagination } from "@/lib/api-helpers";

// GET /api/v1/forms/:id/orders - paginated, ?status= filter.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  if (!(await formAccessRole(auth.admin, auth.userId, id)))
    return apiError(404, "Form not found.");
  const { from, to, page, perPage } = pagination(req);
  const status = new URL(req.url).searchParams.get("status");
  let query = auth.admin
    .from("submissions")
    .select("*, items:submission_items(*)", { count: "exact" })
    .eq("form_id", id)
    .order("created_at", { ascending: false })
    .range(from, to);
  if (status) query = query.eq("status", status);
  const { data, count, error } = await query;
  if (error) return apiError(400, error.message);
  return apiOk({ data: data ?? [], page, per_page: perPage, total: count ?? 0 });
}
