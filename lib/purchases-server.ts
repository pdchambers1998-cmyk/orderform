import type { SupabaseClient } from "@supabase/supabase-js";
import type { BoothForm, Submission, SubmissionItem } from "./types";
import { purchaseBelongsToAccount, type PurchaseAccount } from "./purchases";

/**
 * Server reads for My Purchases (P1-12). Buyer access is
 * service-role-mediated BY DESIGN: there are no buyer RLS policies on
 * submissions, so these helpers run on the admin client AFTER the
 * caller has authenticated the user, and every row they hand back has
 * passed the claim rule (lib/purchases.ts) - by stamp, by email, or
 * both. Pages and API routes must never query submissions for a buyer
 * any other way. Line items live in the submission_items table; they
 * are loaded and attached to `submission.items` here so buyers get the
 * same populated shape the seller pages build.
 */

export interface PurchaseContext {
  submission: Submission;
  form: BoothForm;
  /** The seller's display name, or their account email as a fallback. */
  sellerLabel: string;
}

function isMissingColumnError(error: { code?: string } | null): boolean {
  return Boolean(
    error && (error.code === "42703" || error.code === "PGRST204"),
  );
}

async function attachItems(
  admin: SupabaseClient,
  submissions: Submission[],
): Promise<Submission[]> {
  if (submissions.length === 0) return submissions;
  // NOTE: submission_items has no created_at column (see
  // supabase/schema.sql), so this query must not order by it: the
  // ordering made PostgREST fail the whole read, `data` came back
  // null, and every buyer surface rendered an order with no items
  // (FIXES-ROUND-2 F1). The seller pages read the same rows through
  // the embedded `items:submission_items(*)` join, which specifies no
  // order either - this matches that behavior exactly.
  const { data } = await admin
    .from("submission_items")
    .select("*")
    .in(
      "submission_id",
      submissions.map((s) => s.id),
    );
  const bySubmission = new Map<string, SubmissionItem[]>();
  for (const row of (data ?? []) as SubmissionItem[]) {
    const list = bySubmission.get(row.submission_id) ?? [];
    list.push(row);
    bySubmission.set(row.submission_id, list);
  }
  return submissions.map((s) => ({
    ...s,
    items: bySubmission.get(s.id) ?? [],
  }));
}

/**
 * Every purchase belonging to the account, newest first: stamped rows
 * (user_id = account) OR email-claimed rows (buyer_contact matches the
 * account email, trimmed + case-insensitive - the DB side compares
 * lower(buyer_contact) to the lowercased account email and the pure
 * rule re-verifies each row before it is returned). Before the
 * buyer-accounts migration runs there is no user_id column: the
 * combined query errors and we fall back to the email claim alone,
 * which is exactly the pre-stamp behavior.
 */
export async function getAccountPurchases(
  admin: SupabaseClient,
  account: PurchaseAccount,
): Promise<Submission[]> {
  const email = (account.email ?? "").trim().toLowerCase();
  let rows: Record<string, unknown>[] | null = null;
  if (email) {
    const combined = await admin
      .from("submissions")
      .select("*")
      .or(`user_id.eq.${account.id},buyer_contact.ilike.${email}`)
      .order("created_at", { ascending: false })
      .limit(200);
    if (!combined.error) {
      rows = (combined.data ?? []) as Record<string, unknown>[];
    } else if (isMissingColumnError(combined.error)) {
      const byEmail = await admin
        .from("submissions")
        .select("*")
        .ilike("buyer_contact", email)
        .order("created_at", { ascending: false })
        .limit(200);
      if (!byEmail.error) rows = (byEmail.data ?? []) as Record<string, unknown>[];
    }
  } else {
    const byStamp = await admin
      .from("submissions")
      .select("*")
      .eq("user_id", account.id)
      .order("created_at", { ascending: false })
      .limit(200);
    if (!byStamp.error) rows = (byStamp.data ?? []) as Record<string, unknown>[];
  }
  if (!rows) return [];
  const claimed = (rows as unknown as Submission[]).filter((s) =>
    purchaseBelongsToAccount(s, account),
  );
  return attachItems(admin, claimed);
}

/**
 * One purchase for the detail page / buyer action routes: load by id,
 * then verify the claim rule. Returns null for "not yours" exactly as
 * for "does not exist" - the routes answer 404 either way, so order
 * ids cannot be probed.
 */
export async function loadClaimedPurchase(
  admin: SupabaseClient,
  account: PurchaseAccount,
  submissionId: string,
): Promise<PurchaseContext | null> {
  const { data: row } = await admin
    .from("submissions")
    .select("*")
    .eq("id", submissionId)
    .single();
  if (!row) return null;
  const submission = row as Submission;
  if (!purchaseBelongsToAccount(submission, account)) return null;

  const { data: formRow } = await admin
    .from("forms")
    .select("*")
    .eq("id", submission.form_id)
    .single();
  if (!formRow) return null;
  const form = formRow as unknown as BoothForm;

  const [withItems] = await attachItems(admin, [submission]);

  let sellerLabel = "Seller";
  const { data: profile } = await admin
    .from("profiles")
    .select("email, display_name")
    .eq("id", form.owner_id)
    .single();
  if (profile) {
    sellerLabel =
      (profile.display_name as string | null)?.trim() ||
      (profile.email as string | null) ||
      "Seller";
  }
  return { submission: withItems, form, sellerLabel };
}
