import {
  uid,
  type Block,
  type BlockType,
  type SingletonBlockType,
} from "./types";

/**
 * Builder model helpers for the reference-layout builder (Dec 18, 2026
 * rebuild; see REFERENCE-BUILDER-AUDIT-2026-12-18.md). Pure functions
 * over the block list: the Standard template, the Form Elements rail
 * catalog, merge groups, and page segmentation. The canvas, the rail,
 * and the public renderers all read these so the semantics live in
 * exactly one place. No data-model change: groups ride the optional
 * group_id / group_name fields on Block, pages ride the existing
 * page_break markers.
 */

// ------------------------------------------------------------- templates
/** A fresh block of a type, with the builder's starting configuration. */
export function makeBlock(type: BlockType): Block {
  const base: Block = { id: uid(), type };
  if (
    [
      "short_text", "long_text", "dropdown", "checkboxes", "radio", "number",
      "email", "phone", "price", "rating", "file_upload", "date", "time",
      "slider", "multi_select", "image_choice", "hidden", "calculation", "poll",
    ].includes(type)
  ) {
    base.label = "";
    base.required = false;
    base.options = [];
  }
  if (type === "form_header") {
    base.heading = "";
    base.subheading = "";
  }
  if (type === "payment_instructions") {
    base.text = "";
    base.methods = [];
  }
  if (type === "payment_proof") {
    base.required = false;
    base.instructions = "";
  }
  if (type === "confirmation") {
    base.label = "";
    base.text = "";
    base.required = true; // consent blocks always block submit until checked
  }
  if (type === "text_panel") {
    base.heading = "";
    base.text = "";
  }
  if (type === "countdown") {
    base.heading = "";
    base.text = "";
    base.target_date = "";
    base.target_time = "";
    base.target_tz = "CT";
  }
  if (type === "slider") {
    base.slider_min = 0;
    base.slider_max = 100;
    base.slider_step = 1;
    base.slider_start = 0;
    base.slider_show_value = true;
  }
  if (type === "image_choice") {
    base.image_options = [];
    base.allow_multiple = false;
  }
  if (type === "hidden") {
    base.hidden_value = "";
    base.url_param = "";
  }
  if (type === "calculation") {
    base.calculation = { operation: "sum", source_ids: [], display: "number" };
  }
  if (type === "heading") {
    base.heading = "";
    base.text = "";
  }
  if (type === "hyperlink") {
    base.link_text = "";
    base.link_url = "";
    base.link_style = "link";
  }
  if (type === "image") {
    base.image_url = "";
    base.alt_text = "";
  }
  if (type === "section") {
    base.heading = "";
    base.text = "";
  }
  if (type === "agreement") {
    base.label = "";
    base.heading = "";
    base.agreement_items = [{ id: uid(), text: "" }];
    base.required = true;
  }
  return base;
}

/**
 * The Standard template (audit §1): exactly these blocks, in this
 * order. MOQ Progress and Coupon Code exist in the rail but are NOT on
 * the default canvas. New booths start here.
 */
export const STANDARD_TEMPLATE_TYPES: SingletonBlockType[] = [
  "form_header",
  "products",
  "customer_info",
  "address",
  "payment_instructions",
  "payment_proof",
];

export function standardBlocks(): Block[] {
  return STANDARD_TEMPLATE_TYPES.map((t) => makeBlock(t));
}

/** The blank starting point offered next to Standard in the create dialog. */
export function blankBlocks(): Block[] {
  return [makeBlock("form_header"), makeBlock("products")];
}

// ------------------------------------------------------------ rail catalog
export interface SectionDef {
  type: SingletonBlockType;
  /** Rail + card name, the reference wording. */
  name: string;
  /** Card header badge. */
  badge: string;
  /** Rail icon (emoji, as the reference rail uses pictographs). */
  icon: string;
  /** Whether the card header carries a Required/Optional pill. */
  pill: "toggle" | "static" | "none";
}

export const SECTION_DEFS: SectionDef[] = [
  { type: "form_header", name: "Form Header", badge: "HEADER", icon: "🎨", pill: "none" },
  { type: "products", name: "Products", badge: "PRODUCTS", icon: "📦", pill: "static" },
  { type: "moq_progress", name: "MOQ Progress", badge: "MOQ", icon: "📊", pill: "none" },
  { type: "customer_info", name: "Name & Email", badge: "INFO", icon: "👤", pill: "toggle" },
  { type: "address", name: "Address", badge: "ADDRESS", icon: "🏠", pill: "toggle" },
  { type: "payment_instructions", name: "Payment Info", badge: "PAYMENT", icon: "💰", pill: "toggle" },
  { type: "payment_proof", name: "Payment Proof", badge: "PROOF", icon: "📷", pill: "toggle" },
  { type: "coupon", name: "Coupon Code", badge: "COUPON", icon: "🎟️", pill: "none" },
];

export function sectionDef(type: BlockType): SectionDef | null {
  return SECTION_DEFS.find((s) => s.type === type) ?? null;
}

export interface FieldDef {
  type: BlockType;
  name: string;
  badge: string;
}

/** FIELDS tab, BASIC group (audit §2 order, our type names mapped). */
export const BASIC_FIELD_DEFS: FieldDef[] = [
  { type: "heading", name: "Heading", badge: "HEADING" },
  { type: "agreement", name: "Agreement", badge: "AGREEMENT" },
  { type: "text_panel", name: "Text Box", badge: "TEXT" },
  { type: "short_text", name: "Short Answer", badge: "ANSWER" },
  { type: "long_text", name: "Long Answer", badge: "ANSWER" },
  { type: "number", name: "Number", badge: "ANSWER" },
  { type: "dropdown", name: "Dropdown", badge: "ANSWER" },
  { type: "radio", name: "Single Choice", badge: "ANSWER" },
  { type: "checkboxes", name: "Checkboxes", badge: "ANSWER" },
  { type: "multi_select", name: "Multiple Choice", badge: "ANSWER" },
  { type: "phone", name: "Phone", badge: "ANSWER" },
  { type: "email", name: "Email", badge: "ANSWER" },
  { type: "price", name: "Price", badge: "ANSWER" },
  { type: "date", name: "Date", badge: "ANSWER" },
  { type: "time", name: "Time", badge: "ANSWER" },
  { type: "countdown", name: "Countdown Timer", badge: "TIMER" },
  { type: "rating", name: "Rating", badge: "ANSWER" },
  { type: "slider", name: "Slider", badge: "ANSWER" },
  { type: "file_upload", name: "File Upload", badge: "ANSWER" },
  { type: "image_choice", name: "Image Choice", badge: "ANSWER" },
  { type: "hidden", name: "Hidden Field", badge: "HIDDEN" },
  { type: "calculation", name: "Calculation", badge: "CALC" },
  { type: "poll", name: "Poll", badge: "POLL" },
  { type: "confirmation", name: "Confirmation", badge: "CONSENT" },
];

/** FIELDS tab, LAYOUT group (audit §2). */
export const LAYOUT_FIELD_DEFS: FieldDef[] = [
  { type: "hyperlink", name: "Hyperlink", badge: "LINK" },
  { type: "divider", name: "Divider", badge: "DIVIDER" },
  { type: "image", name: "Image", badge: "IMAGE" },
  { type: "section", name: "Section", badge: "SECTION" },
];

export function fieldDef(type: BlockType): FieldDef | null {
  return (
    BASIC_FIELD_DEFS.find((f) => f.type === type) ??
    LAYOUT_FIELD_DEFS.find((f) => f.type === type) ??
    null
  );
}

/** Display name for any block on a card header / in messages. */
export function blockDisplayName(block: Block): string {
  const s = sectionDef(block.type);
  if (s) return s.name;
  const f = fieldDef(block.type);
  if (f) return f.name;
  if (block.type === "page_break") return "Page Break";
  return block.type;
}

/** Card header badge for any block. */
export function blockBadge(block: Block): string {
  const s = sectionDef(block.type);
  if (s) return s.badge;
  const f = fieldDef(block.type);
  if (f) return f.badge;
  return block.type.toUpperCase();
}

/**
 * Whether a block carries a Required/Optional pill, and whether the
 * pill toggles. Sections use their def; field blocks toggle on
 * block.required (hidden/calculation have no required concept and show
 * no pill, matching the old builder); content blocks show a pill only
 * when they gate submission (confirmation/agreement are always
 * required, so a static pill).
 */
export function blockPill(block: Block): { required: boolean; toggle: boolean } | null {
  const s = sectionDef(block.type);
  if (s) {
    if (s.pill === "none") return null;
    if (s.pill === "static") return { required: true, toggle: false };
    // toggle sections: payment_proof reads its flag plainly; the other
    // sections read "required unless explicitly turned off", matching
    // the submit route and renderers.
    if (block.type === "payment_proof")
      return { required: Boolean(block.required), toggle: true };
    return { required: block.required !== false, toggle: true };
  }
  if (block.type === "hidden" || block.type === "calculation" || block.type === "page_break")
    return null;
  if (block.type === "confirmation" || block.type === "agreement")
    return { required: true, toggle: false };
  if (
    block.type === "heading" || block.type === "hyperlink" || block.type === "divider" ||
    block.type === "image" || block.type === "section" || block.type === "text_panel" ||
    block.type === "countdown"
  )
    return null;
  return { required: Boolean(block.required), toggle: true };
}

// ------------------------------------------------------------- merge groups
/** The block types that carry a "Merge into card above" strip (audit §4). */
export const MERGEABLE_TYPES: BlockType[] = [
  "customer_info",
  "address",
  "payment_instructions",
  "payment_proof",
];

/** Consecutive runs of blocks sharing a group_id (public grouping). */
export function groupRuns(blocks: Block[]): { groupId: string | null; blocks: Block[] }[] {
  const runs: { groupId: string | null; blocks: Block[] }[] = [];
  for (const b of blocks) {
    const gid = b.group_id ?? null;
    const last = runs[runs.length - 1];
    if (gid && last && last.groupId === gid) last.blocks.push(b);
    else runs.push({ groupId: gid, blocks: [b] });
  }
  return runs;
}

/** All members of a group, in list order. */
export function groupMembers(blocks: Block[], groupId: string): Block[] {
  return blocks.filter((b) => (b.group_id ?? null) === groupId);
}

/** Dissolve any group left with a single member (a group of one is no group). */
function dissolveSingletons(blocks: Block[]): Block[] {
  const counts = new Map<string, number>();
  for (const b of blocks) {
    if (b.group_id) counts.set(b.group_id, (counts.get(b.group_id) ?? 0) + 1);
  }
  return blocks.map((b) =>
    b.group_id && (counts.get(b.group_id) ?? 0) < 2
      ? { ...b, group_id: null, group_name: undefined }
      : b,
  );
}

/**
 * Merge a block into the card above it (audit §4): the block joins the
 * above block's group, creating one with the above block as anchor
 * when it has none. No-op when there is no block above, the block
 * above is a page break, or the block is already in that group.
 */
export function mergeIntoAbove(blocks: Block[], blockId: string): Block[] {
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx <= 0) return blocks;
  const above = blocks[idx - 1];
  if (above.type === "page_break") return blocks;
  const gid = above.group_id ?? uid();
  if (blocks[idx].group_id === gid && above.group_id === gid) return blocks;
  return blocks.map((b, i) => {
    if (i === idx - 1 && !b.group_id) return { ...b, group_id: gid };
    if (i === idx) return { ...b, group_id: gid };
    return b;
  });
}

/** Split a whole group back into standalone cards (audit §4). */
export function splitGroup(blocks: Block[], groupId: string): Block[] {
  return blocks.map((b) =>
    (b.group_id ?? null) === groupId ? { ...b, group_id: null, group_name: undefined } : b,
  );
}

/** Remove one member from its group, keeping the rest grouped. */
export function removeFromGroup(blocks: Block[], blockId: string): Block[] {
  const target = blocks.find((b) => b.id === blockId);
  if (!target?.group_id) return blocks;
  const gid = target.group_id;
  const members = groupMembers(blocks, gid);
  const anchor = members[0];
  const next =
    anchor?.id === blockId && members.length > 1
      ? blocks.map((b) => {
          if (b.id === blockId) return { ...b, group_id: null, group_name: undefined };
          if (b.id === members[1].id && anchor.group_name)
            return { ...b, group_name: anchor.group_name };
          return b;
        })
      : blocks.map((b) =>
          b.id === blockId ? { ...b, group_id: null, group_name: undefined } : b,
        );
  return dissolveSingletons(next);
}

/** Delete a block, transferring the group name and dissolving leftovers. */
export function deleteBlock(blocks: Block[], blockId: string): Block[] {
  const target = blocks.find((b) => b.id === blockId);
  let next = blocks.filter((b) => b.id !== blockId);
  if (target?.group_id && target.group_name) {
    const remaining = groupMembers(next, target.group_id);
    if (remaining.length > 0) {
      next = next.map((b) =>
        b.id === remaining[0].id ? { ...b, group_name: target.group_name } : b,
      );
    }
  }
  return dissolveSingletons(next);
}

/** Duplicate a block (or a whole group when the anchor is copied). */
export function duplicateBlock(blocks: Block[], blockId: string): Block[] {
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx < 0) return blocks;
  const src = blocks[idx];
  const gid = src.group_id ?? null;
  const isAnchor = gid != null && groupMembers(blocks, gid)[0]?.id === blockId;
  const clone = (b: Block, newGid: string | null): Block => {
    const c: Block = {
      ...b,
      id: uid(),
      group_id: newGid,
      group_name: newGid ? b.group_name : undefined,
    };
    if (c.agreement_items)
      c.agreement_items = c.agreement_items.map((it) => ({ ...it, id: uid() }));
    return c;
  };
  if (isAnchor && gid) {
    const members = groupMembers(blocks, gid);
    const newGid = uid();
    const copies = members.map((m) => clone(m, newGid));
    const lastIdx = blocks.indexOf(members[members.length - 1]);
    const next = [...blocks];
    next.splice(lastIdx + 1, 0, ...copies);
    return next;
  }
  const copy = clone(src, null);
  const next = [...blocks];
  next.splice(idx + 1, 0, copy);
  return dissolveSingletons(next);
}

/**
 * Move a block (or a whole group, when given its anchor) by a delta
 * within the flat list. Group members move as one unit. Returns the
 * list unchanged when the move would cross a page break.
 */
export function moveBlocks(blocks: Block[], blockId: string, delta: number): Block[] {
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx < 0 || delta === 0) return blocks;
  const src = blocks[idx];
  const gid = src.group_id ?? null;
  const unit =
    gid != null && groupMembers(blocks, gid)[0]?.id === blockId
      ? groupMembers(blocks, gid)
      : [src];
  const start = blocks.indexOf(unit[0]);
  const rest = blocks.filter((b) => !unit.includes(b));
  const target = start + delta;
  if (target < 0 || target > rest.length) return blocks;
  // Refuse to straddle a page break: the unit must not pass over a
  // page_break marker (that would move it to another page).
  const passed =
    delta > 0 ? rest.slice(start, target) : rest.slice(target, start);
  if (passed.some((b) => b.type === "page_break")) return blocks;
  const next = [...rest];
  next.splice(target, 0, ...unit);
  return next;
}

/** Move a unit to the top of its page (audit §3 "Move to top"). */
export function moveBlockToTopOfPage(blocks: Block[], blockId: string): Block[] {
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx < 0) return blocks;
  let pageStart = 0;
  for (let i = idx - 1; i >= 0; i--) {
    if (blocks[i].type === "page_break") {
      pageStart = i + 1;
      break;
    }
  }
  const src = blocks[idx];
  const gid = src.group_id ?? null;
  const unit =
    gid != null && groupMembers(blocks, gid)[0]?.id === blockId
      ? groupMembers(blocks, gid)
      : [src];
  const rest = blocks.filter((b) => !unit.includes(b));
  const insertAt = rest.findIndex((b) => blocks.indexOf(b) >= pageStart);
  const next = [...rest];
  next.splice(insertAt < 0 ? rest.length : insertAt, 0, ...unit);
  return next;
}

// ------------------------------------------------------------------- pages
export interface BuilderPage {
  /** Index of the page_break block that starts this page, or -1 for page 1. */
  breakIndex: number;
  blocks: Block[];
}

/** Pages as the builder shows them: segments between page_break markers. */
export function builderPages(blocks: Block[]): BuilderPage[] {
  const pages: BuilderPage[] = [{ breakIndex: -1, blocks: [] }];
  blocks.forEach((b, i) => {
    if (b.type === "page_break") pages.push({ breakIndex: i, blocks: [] });
    else pages[pages.length - 1].blocks.push(b);
  });
  return pages;
}

/**
 * Insert a new empty page. `afterPage` is the page index the new page
 * follows (-1 = above the first page). Returns the new block list.
 */
export function addPage(blocks: Block[], afterPage: number): Block[] {
  const pages = builderPages(blocks);
  if (afterPage < -1 || afterPage >= pages.length) return blocks;
  if (afterPage === -1) return [makeBlock("page_break"), ...blocks];
  const page = pages[afterPage];
  const lastBlock = page.blocks[page.blocks.length - 1];
  const insertAt = lastBlock ? blocks.indexOf(lastBlock) + 1 : page.breakIndex + 1;
  const next = [...blocks];
  next.splice(insertAt, 0, makeBlock("page_break"));
  return next;
}

/**
 * Remove a page (audit §5): its blocks move to the previous page. The
 * first page cannot be removed. Implemented by deleting the page's
 * starting page_break marker.
 */
export function removePage(blocks: Block[], pageIndex: number): Block[] {
  const pages = builderPages(blocks);
  if (pageIndex <= 0 || pageIndex >= pages.length) return blocks;
  const breakIdx = pages[pageIndex].breakIndex;
  return blocks.filter((_, i) => i !== breakIdx);
}

// ------------------------------------------------- customer info / address
export interface CustomerInfoConfig {
  required: boolean;
  showFullName: boolean;
  showEmail: boolean;
  confirmEmail: boolean;
  showDisplayName: boolean;
  showUsername: boolean;
}

/** Resolve a customer_info block's completeness toggles (absent = shown). */
export function customerInfoConfig(block: Block): CustomerInfoConfig {
  return {
    required: block.required !== false,
    showFullName: block.show_full_name !== false,
    showEmail: block.show_email !== false,
    confirmEmail: Boolean(block.confirm_email),
    showDisplayName: Boolean(block.show_display_name),
    showUsername: block.show_username !== false,
  };
}

export type AddressFieldKey = "name" | "line1" | "line2" | "city" | "state" | "postal" | "country";

/**
 * Whether an address field is required, honoring the block's config:
 * the whole block optional (required === false) makes every field
 * optional; otherwise the per-field flags win over the built-in
 * defaults (line2/state optional, the rest required). Country is
 * required only for international addresses; US forms collect it with
 * a US default in the renderers, as before.
 */
export function addressFieldRequired(block: Block, key: AddressFieldKey): boolean {
  if (block.required === false) return false;
  const cfg = block.address_required_fields;
  switch (key) {
    case "line1":
      return cfg?.line1 !== false;
    case "line2":
      return cfg?.line2 === true;
    case "city":
      return cfg?.city !== false;
    case "state":
      return cfg?.state === true;
    case "postal":
      return cfg?.postal !== false;
    case "country":
      // Country stays required, as it has always been on our forms;
      // the international toggle changes the state field to free
      // text, not the country requirement.
      return true;
    case "name":
    default:
      return true;
  }
}
