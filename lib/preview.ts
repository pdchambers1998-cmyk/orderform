import type { BoothForm, Product, Promotion, ShippingOption } from "@/lib/types";

/**
 * Builder -> preview handoff (P0-1).
 *
 * the reference product's builder Preview renders only the SAVED form. Ours beats that:
 * clicking Preview in the builder serializes the CURRENT builder state
 * (unsaved edits included) into a snapshot in localStorage, keyed by form
 * id, and opens /preview/<id>. The preview page always loads the saved DB
 * state server-side (RLS-scoped to owner/collaborator) and passes it as
 * the fallback; the client then swaps in the snapshot when it is fresh
 * and was taken against that exact saved state.
 *
 * A snapshot is used only when ALL of these hold:
 * - it parses and its form id matches the route's form;
 * - it is younger than PREVIEW_SNAPSHOT_MAX_AGE_MS (a stale snapshot must
 *   never shadow the saved form days later);
 * - its base_updated_at equals the saved form's current updated_at (if
 *   the form was saved after the snapshot was taken, the saved state is
 *   newer than the snapshot and wins).
 * Otherwise the preview renders the saved DB state, exactly like the reference product.
 */
export interface PreviewSnapshot {
  version: 1;
  saved_at: number; // epoch ms when the snapshot was written
  base_updated_at: string; // forms.updated_at the snapshot was taken against
  form: BoothForm;
  products: Product[];
  shipping_options: ShippingOption[];
  promotions: Promotion[];
}

export const PREVIEW_SNAPSHOT_MAX_AGE_MS = 30 * 60 * 1000;

export function previewStorageKey(formId: string): string {
  return `orderform-preview:${formId}`;
}

/** Client-only. Returns false when storage is unavailable/full. */
export function writePreviewSnapshot(snapshot: PreviewSnapshot): boolean {
  try {
    window.localStorage.setItem(
      previewStorageKey(snapshot.form.id),
      JSON.stringify(snapshot),
    );
    return true;
  } catch {
    return false;
  }
}

/** Client-only. Returns null for missing, malformed, mismatched, or stale snapshots. */
export function readPreviewSnapshot(formId: string): PreviewSnapshot | null {
  try {
    const raw = window.localStorage.getItem(previewStorageKey(formId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PreviewSnapshot;
    if (!parsed || parsed.version !== 1 || parsed.form?.id !== formId) return null;
    if (
      typeof parsed.saved_at !== "number" ||
      Date.now() - parsed.saved_at > PREVIEW_SNAPSHOT_MAX_AGE_MS
    ) {
      return null;
    }
    if (!Array.isArray(parsed.products) || !Array.isArray(parsed.shipping_options)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
