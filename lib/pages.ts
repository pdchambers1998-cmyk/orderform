import type { Block } from "@/lib/types";

/**
 * Add Page pagination (P1-9 tranche 2; audit §3 LAYOUT "+ Add Page").
 *
 * A page_break block is a boundary marker in the flat block list, not
 * a container: splitPages() cuts the list into pages at each break and
 * drops the markers. The group-buy renderer (and preview, through the
 * same component) shows one page at a time with Next/Back; the
 * storefront checkout ignores breaks entirely (it keeps its own flow).
 *
 * A page is ACTIVE for a set of answers when at least one of its
 * blocks is visible: a page whose blocks are all hidden by conditions
 * (or a page left empty by adjacent breaks) is skipped by navigation
 * and by submit-time error routing. Per-page validation is the
 * renderer's normal block validation scoped to the page's blocks,
 * which is why page membership is decided here, in one place.
 */

/** The form's pages: block lists in order, page_break markers removed. */
export function splitPages(blocks: Block[]): Block[][] {
  const pages: Block[][] = [[]];
  for (const block of blocks) {
    if (block.type === "page_break") {
      pages.push([]);
    } else {
      pages[pages.length - 1].push(block);
    }
  }
  return pages;
}

/** True when the form uses Add Page at all (more than one page). */
export function hasPageBreaks(blocks: Block[]): boolean {
  return blocks.some((b) => b.type === "page_break");
}

/**
 * Indexes of the pages that have at least one visible block for these
 * answers, in order. Navigation moves between these only.
 */
export function activePageIndexes(pages: Block[][], visibleIds: Set<string>): number[] {
  const out: number[] = [];
  pages.forEach((page, idx) => {
    if (page.some((b) => visibleIds.has(b.id))) out.push(idx);
  });
  return out;
}

/** The page index a block sits on, or -1 when it is not on any page. */
export function pageIndexOfBlock(pages: Block[][], blockId: string): number {
  for (let i = 0; i < pages.length; i++) {
    if (pages[i].some((b) => b.id === blockId)) return i;
  }
  return -1;
}
