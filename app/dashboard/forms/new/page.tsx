import { getServerSupabase } from "@/lib/supabase/server";
import FormBuilder from "@/components/FormBuilder";

export const dynamic = "force-dynamic";

export default async function NewFormPage() {
  const supabase = await getServerSupabase();
  if (!supabase) return null; // layout renders the setup notice instead
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return (
    <div className="relative left-1/2 w-[min(97vw,1500px)] -translate-x-1/2">
      <FormBuilder userId={user!.id} />
    </div>
  );
}
