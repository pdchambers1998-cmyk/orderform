import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/client";
import { isRateLimited } from "@/lib/rate-limit";

// POST /api/report { slug, reason, details } - "Report this form" link target.
export async function POST(req: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (isRateLimited(ip)) {
    return NextResponse.json({ error: "Too many reports." }, { status: 429 });
  }
  let body: { slug?: string; reason?: string; details?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!body.slug || !body.reason) {
    return NextResponse.json({ error: "Missing form or reason." }, { status: 400 });
  }
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  const { data: form } = await supabase
    .from("forms")
    .select("id")
    .eq("slug", body.slug)
    .single();
  if (!form) return NextResponse.json({ error: "Form not found." }, { status: 404 });
  const { error } = await supabase.from("form_reports").insert({
    form_id: form.id,
    reason: String(body.reason).slice(0, 200),
    details: body.details ? String(body.details).slice(0, 2000) : null,
  });
  if (error) return NextResponse.json({ error: "Could not file the report." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
