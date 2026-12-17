import { createHash, randomBytes } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminSupabase } from "./supabase/server";

/**
 * API keys look like `of_live_<40 hex chars>`. Only the SHA-256 hash is
 * stored; the full key is shown to the organizer exactly once at creation.
 * Connected AI agents and scripts use the key as a Bearer token against
 * /api/v1, acting with the key owner's access (own forms + shared forms).
 */

export function generateApiKey(): { key: string; prefix: string; hash: string } {
  const key = `of_live_${randomBytes(20).toString("hex")}`;
  return { key, prefix: key.slice(0, 12), hash: hashApiKey(key) };
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export interface ApiAuth {
  userId: string;
  keyId: string;
  admin: SupabaseClient;
}

/** Resolve a Bearer API key to its owner. Returns null when invalid/revoked. */
export async function authenticateApiKey(req: Request): Promise<ApiAuth | null> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token.startsWith("of_live_")) return null;
  const admin = getAdminSupabase();
  if (!admin) return null;
  const { data } = await admin
    .from("api_keys")
    .select("id, user_id, revoked_at")
    .eq("key_hash", hashApiKey(token))
    .single();
  if (!data || data.revoked_at) return null;
  void admin
    .from("api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id)
    .then(undefined, () => undefined);
  return { userId: data.user_id as string, keyId: data.id as string, admin };
}

/** Can this user access the form (owner or collaborator)? Returns the role. */
export async function formAccessRole(
  admin: SupabaseClient,
  userId: string,
  formId: string,
): Promise<"owner" | "collaborator" | null> {
  const { data: form } = await admin
    .from("forms")
    .select("id, owner_id")
    .eq("id", formId)
    .single();
  if (!form) return null;
  if (form.owner_id === userId) return "owner";
  const { data: collab } = await admin
    .from("form_collaborators")
    .select("id")
    .eq("form_id", formId)
    .eq("user_id", userId)
    .maybeSingle();
  return collab ? "collaborator" : null;
}
