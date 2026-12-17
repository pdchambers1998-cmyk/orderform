import { authenticateApiKey, formAccessRole } from "@/lib/api-auth";
import { apiError, apiOk } from "@/lib/api-helpers";

// POST /api/v1/forms/:id/publish - set status to published.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  const role = await formAccessRole(auth.admin, auth.userId, id);
  if (!role) return apiError(404, "Form not found.");
  const { data, error } = await auth.admin
    .from("forms")
    .update({ status: "published", updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error) return apiError(400, error.message);
  return apiOk(data);
}
