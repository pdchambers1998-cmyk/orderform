import { NextResponse } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { changeOrderStatus } from "@/lib/order-status";
import {
  SUBMISSION_STATUSES,
  type Submission,
  type SubmissionStatus,
} from "@/lib/types";

/**
 * Dashboard status changes go through this route (instead of a direct
 * client-side update) so they share one path (lib/order-status.ts): stock
 * transitions on cancel / un-cancel (P0-3) and buyer status emails (P0-4).
 * RLS still scopes the read/update to forms the signed-in user can access.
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

  let body: { submission_id?: string; status?: string };
  try {
    body = (await req.json()) as { submission_id?: string; status?: string };
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const status = body.status as SubmissionStatus;
  if (
    !body.submission_id ||
    !(SUBMISSION_STATUSES as string[]).includes(status)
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

  const outcome = await changeOrderStatus(supabase, sub as Submission, status);
  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
