import type { SupabaseClient } from "@supabase/supabase-js";
import {
  couponTransitionFor,
  formatCouponFailure,
  type CouponAdjustResult,
  type CouponRedemptionInput,
} from "./coupons";
import type { CouponApplication } from "./pricing";
import type { Coupon, Submission, SubmissionStatus } from "./types";

/**
 * Server-side execution of coupon redemption bookkeeping (P0-6), shared
 * by the submit route, the dashboard status path, and the v1 API. The
 * decisions are the pure helpers in lib/coupons.ts; the counter moves
 * run through the set_order_coupon_state RPC on a service-role client,
 * which verifies every limit under row locks and flips
 * submissions.coupons_applied in the same transaction (exactly once,
 * mirroring lib/stock-server.ts).
 *
 * When the RPC is unavailable (the coupons migration has not run yet),
 * the callers' fallbacks keep the legacy behavior: plain counter
 * increments at submit, nothing on cancel. Orders never fail because
 * the bookkeeping infrastructure is missing; they DO fail when the RPC
 * reports a limit the pre-checks raced past.
 */

/**
 * The buyer's coupon history on one form, for the pricing engine's
 * per-customer and first-order checks: their non-cancelled order count,
 * and their unreleased redemption count per coupon. Legacy orders (no
 * redemption rows; counted via coupons_applied + coupon_codes) are
 * folded in by code so the limits see them too.
 */
export async function loadCouponHistory(
  admin: SupabaseClient,
  formId: string,
  buyerContact: string,
  coupons: Pick<Coupon, "id" | "code">[],
): Promise<{ buyerPriorOrders: number; buyerUsesByCouponId: Record<string, number> }> {
  const contact = buyerContact.trim();
  if (!contact) return { buyerPriorOrders: 0, buyerUsesByCouponId: {} };

  const { count } = await admin
    .from("submissions")
    .select("id", { count: "exact", head: true })
    .eq("form_id", formId)
    .eq("buyer_contact", contact)
    .neq("status", "cancelled");
  const buyerPriorOrders = count ?? 0;

  const buyerUsesByCouponId: Record<string, number> = {};
  const bump = (couponId: string) => {
    buyerUsesByCouponId[couponId] = (buyerUsesByCouponId[couponId] ?? 0) + 1;
  };

  const { data: redemptionRows } = await admin
    .from("coupon_redemptions")
    .select("coupon_id, submission_id, submissions!inner(form_id, buyer_contact, status)")
    .eq("released", false)
    .eq("submissions.form_id", formId)
    .eq("submissions.buyer_contact", contact)
    .neq("submissions.status", "cancelled");
  const redeemedSubmissionIds = new Set<string>();
  for (const row of (redemptionRows ?? []) as {
    coupon_id: string;
    submission_id: string;
  }[]) {
    bump(row.coupon_id);
    redeemedSubmissionIds.add(row.submission_id);
  }

  // Legacy orders have no redemption rows: count their recorded codes.
  // Orders WITH rows also carry coupon_codes, so skip those here to
  // avoid counting one redemption twice.
  const idByCode = new Map(coupons.map((c) => [c.code, c.id]));
  const { data: legacyRows } = await admin
    .from("submissions")
    .select("id, coupon_codes")
    .eq("form_id", formId)
    .eq("buyer_contact", contact)
    .eq("coupons_applied", true)
    .neq("status", "cancelled");
  for (const row of (legacyRows ?? []) as {
    id: string;
    coupon_codes: string[] | null;
  }[]) {
    if (redeemedSubmissionIds.has(row.id)) continue;
    for (const code of row.coupon_codes ?? []) {
      const id = idByCode.get(code);
      if (id) bump(id);
    }
  }
  return { buyerPriorOrders, buyerUsesByCouponId };
}

type RpcOutcome =
  | { kind: "ok"; changed: boolean }
  | { kind: "failure"; error: string }
  | { kind: "infra" };

/** One call to set_order_coupon_state, classified for the callers. */
async function callCouponRpc(
  admin: SupabaseClient,
  submissionId: string,
  redemptions: CouponRedemptionInput[],
  applied: boolean,
): Promise<RpcOutcome> {
  const { data, error } = await admin.rpc("set_order_coupon_state", {
    p_submission_id: submissionId,
    p_redemptions: redemptions,
    p_applied: applied,
  });
  const result = data as CouponAdjustResult | null;
  if (!error && result?.ok) return { kind: "ok", changed: Boolean(result.changed) };
  if (!error && result && !result.ok && result.failure) {
    return { kind: "failure", error: formatCouponFailure(result.failure) };
  }
  // Function missing / unexpected shape: the migration has not run (or
  // the RPC itself faulted). Callers degrade to the legacy behavior.
  if (error) console.error("coupons: RPC failed", error);
  return { kind: "infra" };
}

/** Plain counter moves, the pre-migration fallback (legacy behavior). */
async function fallbackCounterMove(
  admin: SupabaseClient,
  submissionId: string,
  redemptions: (CouponRedemptionInput & { uses: number; budget_used_cents: number })[],
  applied: boolean,
): Promise<void> {
  for (const r of redemptions) {
    await admin
      .from("coupons")
      .update({
        uses: Math.max(0, r.uses + (applied ? 1 : -1)),
        budget_used_cents: Math.max(
          0,
          r.budget_used_cents + (applied ? r.discount_cents : -r.discount_cents),
        ),
      })
      .eq("id", r.coupon_id);
  }
  await admin
    .from("submissions")
    .update({ coupons_applied: applied })
    .eq("id", submissionId);
}

/**
 * Count a just-placed order's redemptions (submit route). Returns
 * { ok: false } only when a limit failed under lock: the caller must
 * delete the order and surface the error, rather than overselling the
 * coupon. Infrastructure failure keeps the order (counters move via
 * the fallback, or not at all if even that fails - logged).
 */
export async function applyOrderCoupons(
  admin: SupabaseClient,
  submissionId: string,
  applications: CouponApplication[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (applications.length === 0) return { ok: true };
  const redemptions: CouponRedemptionInput[] = applications.map((a) => ({
    coupon_id: a.coupon.id,
    discount_cents: a.discount_cents,
  }));
  const outcome = await callCouponRpc(admin, submissionId, redemptions, true);
  if (outcome.kind === "failure") return { ok: false, error: outcome.error };
  if (outcome.kind === "infra") {
    try {
      await fallbackCounterMove(
        admin,
        submissionId,
        applications.map((a) => ({
          coupon_id: a.coupon.id,
          discount_cents: a.discount_cents,
          uses: a.coupon.uses,
          budget_used_cents: a.coupon.budget_used_cents,
        })),
        true,
      );
    } catch (err) {
      console.error("coupons: fallback apply failed", err);
    }
  }
  return { ok: true };
}

/**
 * Release or re-apply an order's redemptions for a status change
 * (cancel / un-cancel), exactly once via coupons_applied. Returns
 * { ok: false } only when a re-apply cannot be honoured (a limit no
 * longer covers the order): the caller must leave the status
 * unchanged. Release-side infrastructure failures are logged and
 * reported as ok, mirroring the stock restore contract.
 */
export async function runCouponTransition(
  admin: SupabaseClient,
  submission: Submission,
  nextStatus: SubmissionStatus,
): Promise<{ ok: true; ran: boolean } | { ok: false; error: string }> {
  const transition = couponTransitionFor(
    submission.status,
    nextStatus,
    submission.coupons_applied,
  );
  if (!transition) return { ok: true, ran: false };

  if (transition === "release") {
    const outcome = await callCouponRpc(admin, submission.id, [], false);
    if (outcome.kind === "failure") {
      // A release has no limit checks, so a failure here is not
      // expected; log it and let the cancellation proceed.
      console.error("coupons: release failed", outcome.error);
    }
    return { ok: true, ran: true };
  }

  // Re-apply (un-cancel): the amounts come from the order's stored
  // redemption rows (released by the cancel). Legacy orders have no
  // rows: rebuild a uses-only entry from the recorded first code.
  const { data: rows } = await admin
    .from("coupon_redemptions")
    .select("coupon_id, discount_cents")
    .eq("submission_id", submission.id);
  let redemptions: CouponRedemptionInput[] = (
    (rows ?? []) as CouponRedemptionInput[]
  ).map((r) => ({ coupon_id: r.coupon_id, discount_cents: r.discount_cents }));
  if (redemptions.length === 0 && submission.coupon_code) {
    const { data: couponRow } = await admin
      .from("coupons")
      .select("id")
      .eq("form_id", submission.form_id)
      .eq("code", submission.coupon_code)
      .maybeSingle();
    if (couponRow) {
      redemptions = [{ coupon_id: couponRow.id as string, discount_cents: 0 }];
    }
  }
  if (redemptions.length === 0) {
    // Nothing recorded to re-apply (e.g. bookkeeping was unavailable
    // when the order was placed): just flip the flag via the RPC's
    // no-op path is impossible, so mark it applied directly.
    await admin
      .from("submissions")
      .update({ coupons_applied: true })
      .eq("id", submission.id);
    return { ok: true, ran: true };
  }
  const outcome = await callCouponRpc(admin, submission.id, redemptions, true);
  if (outcome.kind === "failure") return { ok: false, error: outcome.error };
  if (outcome.kind === "infra") {
    console.error("coupons: re-apply RPC unavailable for order", submission.id);
  }
  return { ok: true, ran: true };
}
