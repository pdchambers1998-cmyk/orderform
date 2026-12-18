import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { isRateLimited } from "@/lib/rate-limit";
import { uid } from "@/lib/types";

// POST /api/upload-proof (multipart, field "file", field "slug")
// Buyer payment-proof upload. Files land in the private payment-proofs
// bucket under <slug>/<random>.<ext>; the returned path is stored on the
// order and sellers view it through a signed URL. Service role required.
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
      { error: "Proof uploads are not enabled on this server." },
      { status: 503 },
    );
  }
  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");
  const slug = String(formData?.get("slug") ?? "");
  if (!(file instanceof File) || !slug) {
    return NextResponse.json({ error: "Missing file." }, { status: 400 });
  }
  if (file.size > 25 * 1024 * 1024) {
    return NextResponse.json({ error: "File is too large (25 MB max)." }, { status: 400 });
  }
  // Images (the reference set: JPG, PNG, GIF, WebP, HEIC, HEIF) or a PDF.
  // HEIC/HEIF files often arrive with an empty or generic MIME type, so fall
  // back to the file extension when the type tells us nothing.
  const rawExt = (file.name.split(".").pop() ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const typeOk =
    file.type.startsWith("image/") ||
    file.type === "application/pdf" ||
    ((file.type === "" || file.type === "application/octet-stream") &&
      ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "pdf"].includes(rawExt));
  if (!typeOk) {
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
  const path = `${slug}/${uid()}.${ext || "bin"}`;
  const buffer = Buffer.from(await file.arrayBuffer());
  const { error } = await admin.storage
    .from("payment-proofs")
    .upload(path, buffer, { contentType: file.type, upsert: false });
  if (error) {
    console.error("upload-proof failed", error);
    return NextResponse.json({ error: "Upload failed. Try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, path });
}
