/**
 * Replace-semantics sync for a form's child collections (products,
 * shipping_options, coupons, promotions), used by the builder save.
 *
 * Why this exists (Vial-N-Go bug, 2026-12-18): the builder's old sync
 * inserted every id-less draft on every save and threw the returned
 * ids away, and it computed the "rows to delete" set from the
 * page-load snapshot of the collection. Rows written by an earlier
 * save in the same session (or by a save that then reported failure
 * partway through) were in neither set, so they were never deleted
 * and never updated: each save added a full duplicate copy of the
 * collection. One booth saved 4 times ended up with 40 product rows
 * and 8 shipping rows.
 *
 * The contract here is idempotent replace: after a sync, the stored
 * set for the form is EXACTLY the submitted set, no matter what state
 * earlier saves left behind.
 *  - The delete set is computed from a FRESH read of the stored ids
 *    at save time, never from a stale snapshot, so orphaned rows from
 *    earlier attempts are collected.
 *  - A draft whose id is actually stored is updated in place, so row
 *    identity survives saves (submission_items.product_id,
 *    submissions.shipping_option_id and coupon product references
 *    keep pointing at the same rows).
 *  - A draft with no id, or an id the store does not hold for this
 *    form, is inserted; the caller writes the returned ids back into
 *    its draft state so the next save updates instead of inserting.
 *
 * The store is an interface so the algorithm is unit-testable without
 * a database (lib/collection-sync.test.mjs drives it with an
 * in-memory fake); FormBuilder supplies the Supabase-backed adapter.
 */
export interface CollectionStore {
  /** Ids of every row currently stored for the form. */
  listIds(formId: string): Promise<string[]>;
  /** Insert one row; resolves to the new row's id. */
  insert(row: Record<string, unknown>): Promise<string>;
  /** Update one stored row by id. */
  update(id: string, row: Record<string, unknown>): Promise<void>;
  /** Delete rows by id (one call, the whole set). */
  remove(ids: string[]): Promise<void>;
}

/**
 * Sync one collection to the submitted drafts. Resolves to the
 * persisted id for each draft, in draft order (undefined only if a
 * store misbehaves and returns no id), so the caller can write the
 * ids back into its draft state.
 */
export async function syncCollectionRows<T extends { id?: string }>(
  store: CollectionStore,
  formId: string,
  drafts: readonly T[],
  toRow: (draft: T, formId: string, idx: number) => Record<string, unknown>,
): Promise<(string | undefined)[]> {
  const existing = new Set(await store.listIds(formId));
  const keep = new Set<string>();
  const assigned: (string | undefined)[] = [];
  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    const row = toRow(draft, formId, i);
    if (draft.id && existing.has(draft.id)) {
      await store.update(draft.id, row);
      keep.add(draft.id);
      assigned.push(draft.id);
    } else {
      const id = await store.insert(row);
      keep.add(id);
      assigned.push(id);
    }
  }
  const removed = [...existing].filter((id) => !keep.has(id));
  if (removed.length) await store.remove(removed);
  return assigned;
}
