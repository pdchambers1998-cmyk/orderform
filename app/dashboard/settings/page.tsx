import { getServerSupabase } from "@/lib/supabase/server";
import { parseSavedBuyerInfo } from "@/lib/saved-info";
import SettingsClient from "@/components/SettingsClient";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const supabase = await getServerSupabase();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const [profile, keys, passkeys] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single(),
    supabase
      .from("api_keys")
      .select("id, name, key_prefix, last_used_at, revoked_at, created_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("passkey_credentials")
      .select("id, device_label, created_at")
      .order("created_at", { ascending: false }),
  ]);

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold">Account settings</h1>
      <SettingsClient
        userId={user.id}
        email={user.email ?? ""}
        initialDisplayName={(profile.data?.display_name as string) ?? ""}
        initialTelegram={(profile.data?.telegram_chat_id as string) ?? ""}
        initialSavedPayments={
          Array.isArray(profile.data?.saved_payment_methods)
            ? profile.data.saved_payment_methods
            : []
        }
        initialSavedInfo={(() => {
          // Saved checkout info (P1-12); the saved email defaults to
          // the account email until the buyer sets their own. Before
          // the migration runs the column is absent and this parses
          // to the empty record.
          const parsed = parseSavedBuyerInfo(profile.data?.saved_buyer_info);
          return parsed.email ? parsed : { ...parsed, email: user.email ?? "" };
        })()}
        initialKeys={keys.data ?? []}
        initialPasskeys={passkeys.data ?? []}
      />
    </div>
  );
}
