import { authenticateApiKey } from "@/lib/api-auth";
import { apiError, apiOk } from "@/lib/api-helpers";

// GET /api/v1/me - who the API key belongs to.
export async function GET(req: Request) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { data: profile } = await auth.admin
    .from("profiles")
    .select("id, email, display_name, created_at")
    .eq("id", auth.userId)
    .single();
  return apiOk(profile ?? { id: auth.userId });
}
