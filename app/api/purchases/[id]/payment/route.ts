import { NextResponse } from "next/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { validatePaymentAttach } from "@/lib/purchases";
import { loadClaimedPurchase } from "@/lib/purchases-server";
import { notifyPaymentAttached } from "@/lib/notify";
import type { PaymentMethod } from "@/lib/types";

/**
 * Pay & Upload Proof (P1-12). A buyer attaches their payment to an
 * order placed under Request payment later (payment_due) after the
 * fact: a proof screenshot (already uploaded through the public
 * /api/upload-proof route, which mints the <slug>/... path) and/or a
 * TXID. Validation is the submit path's own - validatePaymentAttach
 * reuses lib/payment-verification.ts, so a hash method's TXID is
 * format-checked and the seller's own payment address is rejected,
 * exactly as at checkout. On success the order's payment fields are
 * written the same way a submit with payment writes them, so the
 * shared paymentStanding helper (buyer page, seller page, emails)
 * reads the new standing with no forked logic, and the seller gets an
 * email. Same trust path as the buyer edit route: session auth, then
 * the claim rule over the service role.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }
  const supabase = await getServerSupabase();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const admin = getAdminSupabase();
  if (!admin) {
    return NextResponse.json(
      { error: "Payment is unavailable right now." },
      { status: 503 },
    );
  }

  const { id } = await params;
  const account = { id: user.id, email: user.email ?? null };
  const claimed = await loadClaimedPurchase(admin, account, id);
  if (!claimed) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  const { submission, form } = claimed;
  if (!submission.payment_due) {
    return NextResponse.json(
      { error: "This order is not waiting on a payment." },
      { status: 400 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  // The order's payment method, resolved the way the submit route
  // resolves it: by label against the form's payment_instructions
  // block methods.
  let method: PaymentMethod | null = null;
  const label = submission.payment_method?.trim().toLowerCase();
  if (label) {
    const paymentBlock = form.blocks.find(
      (b) => b.type === "payment_instructions",
    );
    method =
      (paymentBlock?.methods ?? []).find(
        (m) => m.label.trim().toLowerCase() === label,
      ) ?? null;
  }

  const decision = validatePaymentAttach(method, form.slug, {
    proofPath: typeof body.proof_path === "string" ? body.proof_path : null,
    verification:
      typeof body.verification === "string" ? body.verification : null,
  });
  if (!decision.ok) {
    return NextResponse.json({ error: decision.error }, { status: 400 });
  }

  const { error } = await admin
    .from("submissions")
    .update({
      payment_proof_url: decision.proofPath ?? submission.payment_proof_url,
      payment_verification: decision.verification ?? submission.payment_verification,
      payment_due: false,
    })
    .eq("id", submission.id);
  if (error) {
    return NextResponse.json(
      { error: "Saving your payment failed. Try again." },
      { status: 500 },
    );
  }

  // Seller notification is best-effort and never fails the attach.
  const { data: profile } = await admin
    .from("profiles")
    .select("email")
    .eq("id", form.owner_id)
    .single();
  await notifyPaymentAttached({
    formTitle: form.title,
    submission: {
      ...submission,
      payment_proof_url: decision.proofPath ?? submission.payment_proof_url,
      payment_verification:
        decision.verification ?? submission.payment_verification,
      payment_due: false,
    },
    sellerEmail: (profile?.email as string) ?? null,
  });

  return NextResponse.json({ ok: true });
}
