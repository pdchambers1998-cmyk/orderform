import Link from "next/link";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { getAccountPurchases } from "@/lib/purchases-server";
import type { BoothForm } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = await getServerSupabase();
  if (!supabase) return null; // layout renders the setup notice instead
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  // Link any pending collaborator invites addressed to this user's email so
  // RLS-based access (can_access_form) picks them up.
  const admin = getAdminSupabase();
  if (admin && user.email) {
    await admin
      .from("form_collaborators")
      .update({ user_id: user.id })
      .eq("invited_email", user.email.toLowerCase())
      .is("user_id", null);
  }

  const { data: ownData } = await supabase
    .from("forms")
    .select("*")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false });
  const own = ((ownData ?? []) as BoothForm[]).map((f) => ({ ...f, role: "owner" as const }));

  const { data: collabRows } = await supabase
    .from("form_collaborators")
    .select("form_id")
    .eq("user_id", user.id);
  const sharedIds = (collabRows ?? []).map((r) => r.form_id as string).filter((id) => !own.some((f) => f.id === id));
  let shared: (BoothForm & { role: "collaborator" })[] = [];
  if (sharedIds.length) {
    const { data } = await supabase.from("forms").select("*").in("id", sharedIds);
    shared = ((data ?? []) as BoothForm[]).map((f) => ({ ...f, role: "collaborator" as const }));
  }
  const forms = [...own, ...shared];

  const { data: subs } = await supabase.from("submissions").select("form_id");
  const counts = new Map<string, number>();
  for (const s of subs ?? []) counts.set(s.form_id, (counts.get(s.form_id) ?? 0) + 1);

  // The buying half of the same account (P1-12): one count, one link,
  // on the same home - no separate buyer area to discover.
  const purchaseCount = admin
    ? (await getAccountPurchases(admin, { id: user.id, email: user.email ?? null }))
        .length
    : 0;

  return (
    <div>
      <Link
        href="/dashboard/purchases"
        className="mb-6 flex items-center justify-between rounded-xl bg-white px-4 py-3 shadow-sm transition hover:shadow"
      >
        <span className="text-sm">
          <span className="font-semibold">My Purchases</span>{" "}
          <span className="text-neutral-500">
            {purchaseCount === 0
              ? "Nothing ordered yet. Orders you place anywhere show up here."
              : `${purchaseCount} order${purchaseCount === 1 ? "" : "s"} across every booth you have bought from.`}
          </span>
        </span>
        <span className="text-sm font-semibold text-emerald-700">View →</span>
      </Link>

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">My Booths</h1>
          <p className="mt-0.5 text-sm text-neutral-500">
            Your forms and storefronts. Create one, share its link, take orders.
          </p>
        </div>
        <Link
          href="/dashboard/forms/new"
          className="rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
        >
          New form
        </Link>
      </div>

      {forms.length === 0 ? (
        <p className="mt-8 rounded-xl bg-white p-6 text-neutral-600 shadow-sm">
          No forms yet. Create your first group-buy form and share its link anywhere: Telegram,
          a group chat, a post.
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {forms.map((form) => (
            <li
              key={form.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-4 shadow-sm"
            >
              <div>
                <p className="font-semibold">
                  {form.title}{" "}
                  {form.role === "collaborator" && (
                    <span className="ml-1 rounded bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800">
                      Shared with you
                    </span>
                  )}
                </p>
                <p className="text-sm text-neutral-500">
                  /f/{form.slug} · {counts.get(form.id) ?? 0} orders ·{" "}
                  <span className={form.status === "published" ? "text-emerald-700" : "text-amber-700"}>
                    {form.status === "published" ? "Published" : "Draft"}
                  </span>
                </p>
              </div>
              <div className="flex gap-2 text-sm">
                {form.status === "published" && (
                  <Link
                    href={`/f/${form.slug}`}
                    className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium hover:bg-neutral-100"
                  >
                    View
                  </Link>
                )}
                <Link
                  href={`/dashboard/forms/${form.id}/submissions`}
                  className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium hover:bg-neutral-100"
                >
                  Orders
                </Link>
                <Link
                  href={`/dashboard/forms/${form.id}`}
                  className="rounded-lg bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-700"
                >
                  Edit
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
