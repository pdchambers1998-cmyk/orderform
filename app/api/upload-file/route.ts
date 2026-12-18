import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { isRateLimited } from "@/lib/rate-limit";
import { uid } from "@/lib/types";
import {
  FIELD_UPLOAD_BUCKET,
  FIELD_UPLOAD_MAX_BYTES,
  fieldUploadPrefixFor,
  fieldUploadTypeOk,
} from "@/lib/file-upload";

// POST /api/upload-file (multipart, field "file", field "slug")
// Buyer File Upload field upload (P1-9). Mirrors /api/upload-proof: files
// land in the private payment-proofs bucket, here under
// field-uploads/<slug>/<random>.<ext>; the returned path is stored in the
// field's order answer and sellers view it through a signed URL. Service
// role required. The builder exposes no type/size settings for this
// field, so the rules are the proof rules: 25 MB cap, images or PDF with
// the HEIC/HEIF extension fallback (lib/file-upload.ts).
export async function POST(req: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (isRateLimited(ip)) {
    return NextResponse.json({ error: "Too many uploads. Wait a minute." }, { status: 429 });
  }
  const admin = getAdminSupabase();
  if (!admin) {
    return NextResponse.json(
      { error: "File uploads are not enabled on this server." },
      { status: 503 },
    );
  }
  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");
  const slug = String(formData?.get("slug") ?? "");
  if (!(file instanceof File) || !slug) {
    return NextResponse.json({ error: "Missing file." }, { status: 400 });
  }
  if (file.size > FIELD_UPLOAD_MAX_BYTES) {
    return NextResponse.json({ error: "File is too large (25 MB max)." }, { status: 400 });
  }
  if (!fieldUploadTypeOk(file.type, file.name)) {
    return NextResponse.json({ error: "Upload an image or PDF." }, { status: 400 });
  }
  const { data: form } = await admin
    .from("forms")
    .select("id")
    .eq("slug", slug)
    .eq("status", "published")
    .single();
  if (!form) return NextResponse.json({ error: "Form not found." }, { status: 404 });

  const ext = (file.name.split(".").pop() ?? "bin").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);
  const path = `${fieldUploadPrefixFor(slug)}${uid()}.${ext || "bin"}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  const { error } = await admin.storage
    .from(FIELD_UPLOAD_BUCKET)
    .upload(path, buffer, { contentType: file.type, upsert: false });
  if (error) {
    console.error("upload-file failed", error);
    return NextResponse.json({ error: "Upload failed. Try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, path });
}
