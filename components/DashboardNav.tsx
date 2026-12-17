"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { getBrowserSupabase } from "@/lib/supabase/client";

export default function DashboardNav({ email }: { email: string }) {
  const router = useRouter();

  async function signOut() {
    const supabase = getBrowserSupabase();
    await supabase?.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="border-b border-neutral-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
        <Link href="/dashboard" className="text-lg font-bold tracking-tight">
          OrderForm
        </Link>
        <div className="flex items-center gap-4 text-sm">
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
