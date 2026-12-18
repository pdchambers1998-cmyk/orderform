/**
 * File Upload field support (P1-9 tranche 1; BACKEND-PARITY.md item 9,
 * audit §3). The reference builder exposes NO type/size settings for this
 * field, so none exist here either; the server-side rules mirror the
 * payment-proof pattern exactly:
 *
 * - Files land in the PRIVATE "payment-proofs" bucket (the same bucket
 *   proofs use; it has no prefix-scoped storage policies and every access
 *   is service-role mediated, so a distinct prefix needs no migration),
 *   under field-uploads/<form slug>/<random>.<ext>.
 * - The size cap is the proof cap: 25 MB (the bucket's own
 *   file_size_limit is also 26214400, so storage enforces it too).
 * - Accepted content mirrors /api/upload-proof: images or PDF, with the
 *   HEIC/HEIF extension fallback for empty/generic MIME types.
 * - The order stores the storage PATH in the field's answer; sellers open
 *   it through a signed URL minted server-side on the order page, exactly
 *   like a payment proof.
 * - The submit route validates the reference the same way it validates
 *   payment_proof_url (presence when required) plus this prefix check,
 *   so a buyer cannot stuff an arbitrary string or another form's path
 *   into an answer.
 */

export const FIELD_UPLOAD_BUCKET = "payment-proofs";
export const FIELD_UPLOAD_PREFIX = "field-uploads";
export const FIELD_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
export const FIELD_UPLOAD_TYPES_LINE = "JPG, PNG, GIF, WebP, HEIC, HEIF, or PDF (max 25MB)";
export const FIELD_UPLOAD_ACCEPT = "image/*,application/pdf,.heic,.heif";

const SLUG_RE = /^[a-z0-9][a-z0-9-_]*$/i;
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*\.[A-Za-z0-9]{1,8}$/;

/** The storage path an upload for this form must live under. */
export function fieldUploadPrefixFor(slug: string): string {
  return `${FIELD_UPLOAD_PREFIX}/${slug}/`;
}

/**
 * True when `path` is a well-formed field-upload reference FOR THIS FORM:
 * the field-uploads prefix, this form's slug segment, and a single plain
 * file name (no traversal, no nested folders, no URLs).
 */
export function isValidFieldUploadPath(
  path: unknown,
  slug: string,
): path is string {
  if (typeof path !== "string" || !SLUG_RE.test(slug)) return false;
  const prefix = fieldUploadPrefixFor(slug);
  if (!path.startsWith(prefix)) return false;
  const rest = path.slice(prefix.length);
  return FILE_RE.test(rest);
}

/**
 * The accept test shared by the upload route: an image or PDF MIME type,
 * or (for the empty/generic MIME types phones often send) one of the
 * known image/PDF extensions. Identical rule to /api/upload-proof.
 */
export function fieldUploadTypeOk(mime: string, fileName: string): boolean {
  const rawExt = (fileName.split(".").pop() ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return (
    mime.startsWith("image/") ||
    mime === "application/pdf" ||
    ((mime === "" || mime === "application/octet-stream") &&
      ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "pdf"].includes(rawExt))
  );
}
