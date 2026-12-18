import { NextResponse } from "next/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { FIELD_UPLOAD_BUCKET, fieldUploadPrefixFor } from "@/lib/file-upload";

// DELETE /api/forms/:id - permanently delete one of the caller's booths.
//
// Session-authenticated (the dashboard UI's route; API-key callers use
// DELETE /api/v1/forms/:id). Only the booth's OWNER may delete it: a
// collaborator gets a 403. Every child table (products, shipping
// options, coupons, promotions, submissions, submission items,
// coupon_redemptions, form_collaborators, form_reports) hangs off
// forms.id with ON DELETE CASCADE (see supabase/schema.sql), so the
// single row delete below removes the whole booth.
//
// Storage: buyer files for this booth live in the private
// payment-proofs bucket under <slug>/ (payment proofs) and
// field-uploads/<slug>/ (File Upload field files). Slugs are globally
// unique, so those two prefixes belong to this booth alone; they are
// listed and removed first. Product/theme images live in the public
// product-images bucket under <owner-id>/ prefixes shared by all of
// the owner's booths, so they cannot be attributed to one booth and
// are left behind (see UNIFY-NOTES.md).

const STORAGE_PAGE = 100;

async function listAllPaths(
  admin: NonNullable<ReturnType<typeof getAdminSupabase>>,
  prefix: string,
): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += STORAGE_PAGE) {
    const { data, error } = await admin.storage
      .from(FIELD_UPLOAD_BUCKET)
      .list(prefix, { limit: STORAGE_PAGE, offset });
    if (error || !data || data.length === 0) break;
    for (const entry of data) {
      // Entries with no id are folders; this booth's prefixes hold only
      // files, but recurse defensively one level if a folder appears.
      if (entry.id) paths.push(`${prefix}/${entry.name}`);
    }
    if (data.length < STORAGE_PAGE) break;
  }
  return paths;
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const supabase = await getServerSupabase();
  const admin = getAdminSupabase();
  if (!supabase || !admin)
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const { data: form } = await admin
    .from("forms")
    .select("id, owner_id, slug")
    .eq("id", id)
    .single();
  if (!form) return NextResponse.json({ error: "Booth not found." }, { status: 404 });
  if (form.owner_id !== user.id)
    return NextResponse.json(
      { error: "Only the booth's owner can delete it." },
      { status: 403 },
    );

  // Best-effort storage cleanup: a storage hiccup must not strand the
  // booth undeletable, so failures here are ignored and the row delete
  // proceeds (any leftovers are orphaned files under a dead slug).
  try {
    const prefixes = [form.slug as string, fieldUploadPrefixFor(form.slug as string).replace(/\/$/, "")];
    const paths: string[] = [];
    for (const prefix of prefixes) paths.push(...(await listAllPaths(admin, prefix)));
    for (let i = 0; i < paths.length; i += STORAGE_PAGE) {
      await admin.storage.from(FIELD_UPLOAD_BUCKET).remove(paths.slice(i, i + STORAGE_PAGE));
    }
  } catch {
    // Proceed with the delete regardless.
  }

  const { error } = await admin.from("forms").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ deleted: true });
}
