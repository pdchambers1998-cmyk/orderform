import { authenticateApiKey, formAccessRole, type ApiAuth } from "./api-auth";
import { apiError, apiOk, pagination, readJson } from "./api-helpers";

/**
 * Shared CRUD for form child collections (products, shipping_options,
 * coupons, promotions). Each route file binds a table name and a row
 * sanitizer that whitelists writable fields.
 */
export function childCollection(
  table: string,
  sanitize: (body: Record<string, unknown>, formId: string) => Record<string, unknown>,
) {
  async function guard(req: Request, formId: string): Promise<ApiAuth | Response> {
    const auth = await authenticateApiKey(req);
    if (!auth) return apiError(401, "Invalid or missing API key.");
    if (!(await formAccessRole(auth.admin, auth.userId, formId)))
      return apiError(404, "Form not found.");
    return auth;
  }

  return {
    async list(req: Request, formId: string) {
      const auth = await guard(req, formId);
      if (auth instanceof Response) return auth;
      const { from, to, page, perPage } = pagination(req);
      const { data, count } = await auth.admin
        .from(table)
        .select("*", { count: "exact" })
        .eq("form_id", formId)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true })
        .range(from, to);
      return apiOk({ data: data ?? [], page, per_page: perPage, total: count ?? 0 });
    },

    async create(req: Request, formId: string) {
      const auth = await guard(req, formId);
      if (auth instanceof Response) return auth;
      const body = await readJson(req);
      const { data, error } = await auth.admin
        .from(table)
        .insert(sanitize(body, formId))
        .select("*")
        .single();
      if (error) return apiError(400, error.message);
      return apiOk(data, 201);
    },

    async update(req: Request, formId: string, itemId: string) {
      const auth = await guard(req, formId);
      if (auth instanceof Response) return auth;
      const body = await readJson(req);
      const row = sanitize(body, formId);
      delete row.form_id;
      const { data, error } = await auth.admin
        .from(table)
        .update(row)
        .eq("id", itemId)
        .eq("form_id", formId)
        .select("*")
        .single();
      if (error) return apiError(400, error.message);
      return apiOk(data);
    },

    async remove(req: Request, formId: string, itemId: string) {
      const auth = await guard(req, formId);
      if (auth instanceof Response) return auth;
      const { error } = await auth.admin
        .from(table)
        .delete()
        .eq("id", itemId)
        .eq("form_id", formId);
      if (error) return apiError(400, error.message);
      return apiOk({ deleted: true });
    },
  };
}
