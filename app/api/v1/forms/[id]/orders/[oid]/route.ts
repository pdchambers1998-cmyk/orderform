import { authenticateApiKey, formAccessRole } from "@/lib/api-auth";
import { apiError, apiOk, readJson } from "@/lib/api-helpers";
import { runCouponTransition } from "@/lib/coupons-server";
import { runStockTransition } from "@/lib/stock-server";
import {
  SUBMISSION_STATUSES,
  type Submission,
  type SubmissionStatus,
} from "@/lib/types";

type Ctx = { params: Promise<{ id: string; oid: string }> };
const STATUSES: readonly string[] = SUBMISSION_STATUSES;

// GET /api/v1/forms/:id/orders/:oid
export async function GET(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id, oid } = await ctx.params;
  if (!(await formAccessRole(auth.admin, auth.userId, id)))
    return apiError(404, "Form not found.");
  const { data } = await auth.admin
    .from("submissions")
    .select("*, items:submission_items(*)")
    .eq("id", oid)
    .eq("form_id", id)
    .single();
  if (!data) return apiError(404, "Order not found.");
  return apiOk(data);
}

// PATCH /api/v1/forms/:id/orders/:oid - update status.
export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await authenticateApiKey(req);
  if (!auth) return apiError(401, "Invalid or missing API key.");
  const { id, oid } = await ctx.params;
  if (!(await formAccessRole(auth.admin, auth.userId, id)))
    return apiError(404, "Form not found.");
  const body = await readJson(req);
  const patch: Record<string, unknown> = {};
  if (typeof body.status === "string" && STATUSES.includes(body.status))
    patch.status = body.status;
  if (Object.keys(patch).length === 0) return apiError(400, "Nothing to update.");
  // Stock transitions (P0-3): cancelling restores the order's stock and
  // un-cancelling re-applies it, exactly as the dashboard status route
  // does. A failed re-apply leaves the status unchanged.
  if (typeof patch.status === "string") {
    const { data: current } = await auth.admin
      .from("submissions")
      .select("*")
      .eq("id", oid)
      .eq("form_id", id)
      .single();
    if (!current) return apiError(404, "Order not found.");
    const outcome = await runStockTransition(
      auth.admin,
      current as Submission,
      patch.status as SubmissionStatus,
    );
    if (!outcome.ok) return apiError(400, outcome.error);
    // Coupon transitions (P0-6): cancelling releases the order's coupon
    // redemptions and un-cancelling re-applies them, exactly as the
    // dashboard status route does. A failed re-apply leaves the status
    // unchanged.
    const couponOutcome = await runCouponTransition(
      auth.admin,
      current as Submission,
      patch.status as SubmissionStatus,
    );
    if (!couponOutcome.ok) return apiError(400, couponOutcome.error);
  }
  const { data, error } = await auth.admin
    .from("submissions")
    .update(patch)
    .eq("id", oid)
    .eq("form_id", id)
    .select("*, items:submission_items(*)")
    .single();
  if (error) return apiError(400, error.message);
  return apiOk(data);
}
