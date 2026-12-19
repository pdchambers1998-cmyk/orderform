import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/client";
import SetupNotice from "@/components/SetupNotice";
import type { BoothForm, Product } from "@/lib/types";
import { normalizePublicImageUrl } from "@/lib/image-url";

export const dynamic = "force-dynamic";

/**
 * A seller's booth index: every published booth owned by one seller, at
 * /store/<owner-id> (the owner's Supabase user id; the builder shows this
 * link on each published booth). One booth model: list-layout and
 * store-layout booths are all listed here.
 */
export default async function StoreIndexPage({
  params,
}: {
  params: Promise<{ ownerId: string }>;
}) {
  const { ownerId } = await params;
  if (!isSupabaseConfigured()) {
    return (
      <main className="px-4">
        <SetupNotice />
      </main>
    );
  }

  // Anon client: RLS only exposes published forms and their public children.
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  const { data: forms } = await supabase
    .from("forms")
    .select("*")
    .eq("owner_id", ownerId)
    .eq("status", "published")
    .order("created_at", { ascending: true });
  const stores = (forms ?? []) as BoothForm[];
  if (stores.length === 0) notFound();

  const { data: productRows } = await supabase
    .from("products")
    .select("*")
    .in("form_id", stores.map((f) => f.id))
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  const productsByForm = new Map<string, Product[]>();
  for (const p of (productRows ?? []) as Product[]) {
    const list = productsByForm.get(p.form_id) ?? [];
    list.push(p);
    productsByForm.set(p.form_id, list);
  }

  return (
    <main className="min-h-screen bg-[#f6f7f5] text-neutral-900">
      <div className="mx-auto w-full max-w-5xl px-4 py-10">
        <header className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight">Booths</h1>
          <p className="mt-2 text-neutral-600">
            Every booth from this seller. Pick one to browse and order.
          </p>
        </header>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stores.map((store) => {
            const items = productsByForm.get(store.id) ?? [];
            const cover =
              normalizePublicImageUrl(
                store.theme?.header_image_url ?? items.find((p) => p.image_url)?.image_url,
              ) || null;
            return (
              <Link
                key={store.id}
                href={`/f/${store.slug}`}
                className="group flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm transition hover:shadow-md"
                style={{ borderRadius: store.theme?.block_radius ?? 16 }}
              >
                {cover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cover} alt="" className="aspect-[16/9] w-full object-cover" />
                ) : (
                  <div className="flex aspect-[16/9] w-full items-center justify-center bg-neutral-100 text-5xl">
                    🏪
                  </div>
                )}
                <div className="flex flex-1 flex-col p-4">
                  <h2 className="font-semibold leading-snug group-hover:underline">
                    {store.title}
                  </h2>
                  {store.description && (
                    <p className="mt-1 line-clamp-2 text-sm text-neutral-500">
                      {store.description}
                    </p>
                  )}
                  <p className="mt-auto pt-3 text-sm font-medium text-neutral-500">
                    {items.length} product{items.length === 1 ? "" : "s"}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
        <footer className="pb-4 pt-10 text-center text-xs text-neutral-400">
          Powered by <span className="font-semibold">BoothForm</span>
        </footer>
      </div>
    </main>
  );
}
