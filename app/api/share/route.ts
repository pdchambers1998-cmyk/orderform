import { NextResponse } from "next/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";

// Session-authenticated collaborator management for the dashboard UI.
// (The /api/v1 collaborators endpoints do the same job for API-key callers.)

async function ownerCheck(formId: string) {
  const supabase = await getServerSupabase();
  const admin = getAdminSupabase();
  if (!supabase || !admin) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: form } = await admin
    .from("forms")
    .select("id, owner_id")
    .eq("id", formId)
    .single();
  if (!form) return null;
  return { user, admin, isOwner: form.owner_id === user.id };
}

export async function GET(req: Request) {
  const formId = new URL(req.url).searchParams.get("form_id") ?? "";
  const ctx = await ownerCheck(formId);
  if (!ctx) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const { data } = await ctx.admin
    .from("form_collaborators")
    .select("*")
    .eq("form_id", formId);
  return NextResponse.json({ data: data ?? [] });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { form_id?: string; email?: string };
  if (!body.form_id) return NextResponse.json({ error: "Missing form." }, { status: 400 });
  const ctx = await ownerCheck(body.form_id);
  if (!ctx) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (!ctx.isOwner)
    return NextResponse.json({ error: "Only the owner can share this form." }, { status: 403 });
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!email.includes("@"))
    return NextResponse.json({ error: "A valid email is required." }, { status: 400 });

  const { data: profile } = await ctx.admin
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  const { data, error } = await ctx.admin
    .from("form_collaborators")
    .upsert(
      { form_id: body.form_id, invited_email: email, user_id: profile?.id ?? null, role: "collaborator" },
      { onConflict: "form_id,invited_email" },
    )
    .select("*")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json(data, { status: 201 });
}

export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { form_id?: string; email?: string };
  if (!body.form_id) return NextResponse.json({ error: "Missing form." }, { status: 400 });
  const ctx = await ownerCheck(body.form_id);
  if (!ctx) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (!ctx.isOwner)
    return NextResponse.json({ error: "Only the owner can share this form." }, { status: 403 });
  const { error } = await ctx.admin
    .from("form_collaborators")
    .delete()
    .eq("form_id", body.form_id)
    .eq("invited_email", String(body.email ?? "").toLowerCase());
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ deleted: true });
}
