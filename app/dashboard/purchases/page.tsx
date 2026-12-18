import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { buyerStatusLabel } from "@/lib/purchases";
import { getAccountPurchases } from "@/lib/purchases-server";
import { formatMoney, formatOrderNumber, type BoothForm, type Submission } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * My Purchases (P1-12): every order that belongs to this account -
 * stamped at a signed-in checkout or claimed by the email rule
 * (lib/purchases.ts) - across ALL sellers and booths, in the same
 * unified dashboard as My Booths. Reads go through the service role
 * with the claim rule applied (lib/purchases-server.ts); there is no
 * buyer RLS path to submissions.
 */
export default async function PurchasesPage() {
  const supabase = await getServerSupabase();
  if (!supabase) {
    return (
      <p className="text-sm text-neutral-600">
        Supabase is not configured, so purchases cannot be loaded.
      </p>
    );
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/dashboard/purchases");

  const admin = getAdminSupabase();
  if (!admin) {
    return (
      <p className="text-sm text-neutral-600">
        Purchases are unavailable right now.
      </p>
    );
  }

  const account = { id: user.id, email: user.email ?? null };
  const purchases = await getAccountPurchases(admin, account);

  // Booth names + seller labels for the rows, in two batch reads.
  const formIds = [...new Set(purchases.map((p) => p.form_id))];
  const formsById = new Map<string, BoothForm>();
  const sellerByOwner = new Map<string, string>();
  if (formIds.length > 0) {
    const { data: formRows } = await admin
      .from("forms")
      .select("*")
      .in("id", formIds);
    for (const row of (formRows ?? []) as unknown as BoothForm[]) {
      formsById.set(row.id, row);
    }
    const ownerIds = [...new Set([...formsById.values()].map((f) => f.owner_id))];
    if (ownerIds.length > 0) {
      const { data: profiles } = await admin
        .from("profiles")
        .select("id, email, display_name")
        .in("id", ownerIds);
      for (const p of (profiles ?? []) as {
        id: string;
        email: string | null;
        display_name: string | null;
      }[]) {
        sellerByOwner.set(p.id, p.display_name?.trim() || p.email || "Seller");
      }
    }
  }

  function itemsSummary(s: Submission): string {
    const names = (s.items ?? []).map(
      (i) => `${i.quantity} x ${i.product_name}`,
    );
    if (names.length === 0) return "No items recorded";
    if (names.length <= 2) return names.join(", ");
    return `${names.slice(0, 2).join(", ")} +${names.length - 2} more`;
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">My Purchases</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Everything you have ordered, from every booth, in one place.
        </p>
      </div>

      {purchases.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-black/20 bg-white p-8 text-center">
          <p className="font-semibold">No purchases yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-neutral-600">
            Orders you place while signed in show up here automatically.
            Orders you placed as a guest appear too, as long as the email
            on the order matches your account email ({user.email}).
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {purchases.map((s) => {
            const form = formsById.get(s.form_id);
            return (
              <li key={s.id}>
                <Link
                  href={`/dashboard/purchases/${s.id}`}
                  className="block rounded-2xl border border-black/10 bg-white p-4 transition hover:border-black/25"
                >
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-semibold">
                      {form?.title ?? "Booth"}
                    </span>
                    <span className="text-sm text-neutral-500">
                      {form ? (sellerByOwner.get(form.owner_id) ?? "Seller") : ""}
                    </span>
                    <span className="ml-auto text-sm font-bold">
                      {formatMoney(s.total_cents)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-600">
                    <span>
                      {s.order_number
                        ? formatOrderNumber(s.order_number)
                        : "Order"}
                    </span>
                    <span>{`Placed as ${s.buyer_name}`}</span>
                    <span>
                      {new Date(s.created_at).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </span>
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-700">
                      {buyerStatusLabel(s.status)}
                    </span>
                    {s.tracking_number && (
                      <span className="text-xs">
                        Tracking: <span className="font-mono">{s.tracking_number}</span>
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-sm text-neutral-600">
                    {itemsSummary(s)}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
