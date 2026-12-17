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
    <div>
      <h1 className="mb-6 text-2xl font-bold">New form</h1>
      <FormBuilder userId={user!.id} />
    </div>
  );
}
