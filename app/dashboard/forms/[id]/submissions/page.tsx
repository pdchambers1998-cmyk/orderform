import { notFound } from "next/navigation";
import { getServerSupabase } from "@/lib/supabase/server";
import SubmissionsTable from "@/components/SubmissionsTable";
import type { BoothForm, Submission } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function SubmissionsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await getServerSupabase();
  if (!supabase) return null; // layout renders the setup notice instead

  const { data: form } = await supabase
    .from("forms")
    .select("*")
    .eq("id", id)
    .single();
  if (!form) notFound();

  const { data: subs } = await supabase
    .from("submissions")
    .select("*, items:submission_items(*)")
    .eq("form_id", id)
    .order("created_at", { ascending: false });

  return (
    <SubmissionsTable
      form={form as BoothForm}
      initialSubmissions={(subs ?? []) as Submission[]}
    />
  );
}
