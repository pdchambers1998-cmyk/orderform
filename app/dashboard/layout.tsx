import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getServerSupabase } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { safeNextPath } from "@/lib/purchases";
import DashboardNav from "@/components/DashboardNav";
import SetupNotice from "@/components/SetupNotice";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) {
    return (
      <main className="px-4">
        <SetupNotice />
      </main>
    );
  }
  const supabase = await getServerSupabase();
  const {
    data: { user },
  } = await supabase!.auth.getUser();
  if (!user) {
    // Preserve the page the user wanted (stamped by proxy.ts) so the
    // login can return them to it - the confirmation email's purchase
    // links depend on this (P1-12). safeNextPath only ever allows
    // same-site dashboard paths back out.
    const pathname = (await headers()).get("x-pathname");
    const next =
      pathname && pathname.startsWith("/dashboard") && pathname !== "/dashboard"
        ? safeNextPath(pathname)
        : null;
    redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  }

  return (
    <div className="min-h-screen">
      <DashboardNav email={user.email ?? ""} />
      <main className="mx-auto w-full max-w-5xl px-4 py-8">{children}</main>
    </div>
  );
}
