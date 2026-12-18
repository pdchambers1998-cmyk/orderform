"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabase/client";

/**
 * The unified account shell (P1-12): ONE login, one home. Buying
 * (My Purchases) and selling (My Booths) are two tabs of the same
 * dashboard, beside Settings and the API page - no separate buyer
 * area, no second sign-in.
 */
export default function DashboardNav({ email }: { email: string }) {
  const router = useRouter();
  const pathname = usePathname();

  async function signOut() {
    const supabase = getBrowserSupabase();
    await supabase?.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const tabCls = (active: boolean) =>
    `rounded-lg px-3 py-1.5 font-medium ${
      active ? "bg-neutral-900 text-white" : "hover:bg-neutral-100"
    }`;

  return (
    <header className="border-b border-neutral-200 bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <Link href="/dashboard" className="text-lg font-bold tracking-tight">
          BoothForm
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          <Link
            href="/dashboard"
            className={tabCls(
              pathname === "/dashboard" || pathname.startsWith("/dashboard/forms"),
            )}
          >
            My Booths
          </Link>
          <Link
            href="/dashboard/purchases"
            className={tabCls(pathname.startsWith("/dashboard/purchases"))}
          >
            My Purchases
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-4 text-sm">
          <Link href="/dashboard/settings" className="font-medium hover:underline">
            Settings
          </Link>
          <Link href="/developers" className="font-medium hover:underline">
            API
          </Link>
          <span className="hidden text-neutral-500 sm:inline">{email}</span>
          <button
            onClick={signOut}
            className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium hover:bg-neutral-100"
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
