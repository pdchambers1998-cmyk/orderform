import { authenticateApiKey, formAccessRole } from "@/lib/api-auth";
import { apiError, apiOk, readJson } from "@/lib/api-helpers";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/v1/forms/:id/collaborators
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  if (!(await formAccessRole(auth.admin, auth.userId, id)))
    return apiError(404, "Form not found.");
  const { data } = await auth.admin
    .from("form_collaborators")
    .select("*")
    .eq("form_id", id);
  return apiOk({ data: data ?? [] });
}

// POST /api/v1/forms/:id/collaborators { email, role? } - owner only.
// Links the collaborator's account when that email has signed up; otherwise
// the invite waits as an email-only row and links on their first API/dashboard
// access after signup (matched by email at read time in the dashboard).
export async function POST(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  const role = await formAccessRole(auth.admin, auth.userId, id);
  if (!role) return apiError(404, "Form not found.");
  if (role !== "owner") return apiError(403, "Only the owner can share this form.");
  const body = await readJson(req);
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!email.includes("@")) return apiError(400, "A valid email is required.");

  // Resolve the invited user's id when they already have an account.
  const { data: profile } = await auth.admin
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  const { data, error } = await auth.admin
    .from("form_collaborators")
    .upsert(
      {
        form_id: id,
        invited_email: email,
        user_id: profile?.id ?? null,
        role: "collaborator",
      },
      { onConflict: "form_id,invited_email" },
    )
    .select("*")
    .single();
  if (error) return apiError(400, error.message);
  return apiOk(data, 201);
}

// DELETE /api/v1/forms/:id/collaborators?email= - owner only.
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id } = await ctx.params;
  const role = await formAccessRole(auth.admin, auth.userId, id);
  if (!role) return apiError(404, "Form not found.");
  if (role !== "owner") return apiError(403, "Only the owner can share this form.");
  const email = new URL(req.url).searchParams.get("email") ?? "";
  const { error } = await auth.admin
    .from("form_collaborators")
    .delete()
    .eq("form_id", id)
    .eq("invited_email", email.toLowerCase());
  if (error) return apiError(400, error.message);
  return apiOk({ deleted: true });
}
