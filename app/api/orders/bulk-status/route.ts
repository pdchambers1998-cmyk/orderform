import { NextResponse } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { changeOrderStatus } from "@/lib/order-status";
import {
  SUBMISSION_STATUSES,
  type Submission,
  type SubmissionStatus,
} from "@/lib/types";

const MAX_BULK = 200;

/**
 * Bulk status change from the orders list (P0-4). Every order goes through
 * the same per-order path as a single change (lib/order-status.ts: stock
 * transition, then the status update, then the buyer email). An order whose
 * transition cannot be honoured - e.g. un-cancelling an order whose stock
 * no longer covers it - is skipped and reported with its reason instead of
 * failing the whole batch.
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

  let body: { submission_ids?: unknown; status?: string };
  try {
    body = (await req.json()) as { submission_ids?: unknown; status?: string };
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const status = body.status as SubmissionStatus;
  const ids = Array.isArray(body.submission_ids)
    ? body.submission_ids.filter((x): x is string => typeof x === "string")
    : [];
  if (
    ids.length === 0 ||
    ids.length > MAX_BULK ||
    !(SUBMISSION_STATUSES as string[]).includes(status)
  ) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // RLS scopes this to forms the signed-in user can access; ids outside
  // that scope simply come back missing and are reported as skipped.
  const { data: rows } = await supabase
    .from("submissions")
    .select("*")
    .in("id", ids);
  const byId = new Map((rows ?? []).map((r) => [r.id as string, r as Submission]));

  const updated: string[] = [];
  const skipped: { id: string; order_number: string | null; error: string }[] = [];
  for (const id of ids) {
    const submission = byId.get(id);
    if (!submission) {
      skipped.push({ id, order_number: null, error: "Order not found." });
      continue;
    }
    const outcome = await changeOrderStatus(supabase, submission, status);
    if (outcome.ok) {
      updated.push(id);
    } else {
      skipped.push({
        id,
        order_number: submission.order_number,
        error: outcome.error,
      });
    }
  }

  return NextResponse.json({ ok: true, updated, skipped });
}
