import { NextResponse } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { applyOrderEdit, type OrderEditInput } from "@/lib/order-edit-server";
import type { Submission } from "@/lib/types";

/**
 * Seller order edits (P1-11) go through this route so they share one
 * path (lib/order-edit-server.ts): server-side re-pricing through the
 * single pricing engine, exactly-once stock replacement, coupon
 * redemption reconciliation, the adjustments record + edit history,
 * and the opt-in buyer email. RLS scopes the submission read/update to
 * forms the signed-in user can access, the same access rule as the
 * status/tracking routes. There is deliberately no v1 API edit
 * endpoint in this item (noted as deferred in BACKEND-PARITY.md).
 */
export async function POST(req: Request) {
  const supabase = await getServerSupabase();
  if (!supabase) {
    return NextResponse.json(
      { error: "Server is not configured yet." },
      { status: 503 },
    );
  }
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  let body: { submission_id?: string; edit?: OrderEditInput };
  try {
    body = (await req.json()) as { submission_id?: string; edit?: OrderEditInput };
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const edit = body.edit;
  if (
    !body.submission_id ||
    !edit ||
    !Array.isArray(edit.items) ||
    typeof edit.buyer_name !== "string" ||
    typeof edit.buyer_contact !== "string" ||
    !Array.isArray(edit.keep_coupon_codes)
  ) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const { data: sub } = await supabase
    .from("submissions")
    .select("*")
    .eq("id", body.submission_id)
    .single();
  if (!sub) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  const outcome = await applyOrderEdit(
    supabase,
    sub as Submission,
    { id: userData.user.id, email: userData.user.email ?? null },
    edit,
  );
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.error }, { status: 400 });
  }
  return NextResponse.json({
    ok: true,
    changed: outcome.changed,
    total_cents: outcome.total_cents,
  });
}
