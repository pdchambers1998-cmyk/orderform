/**
 * Saved buyer information (P1-12 scope addition, the reference product's Saved
 * Checkout Info). One account-level record on profiles.saved_buyer_info
 * (a jsonb column, the same storage pattern as
 * profiles.saved_payment_methods from P0-7; added by
 * supabase/migration-2026-12-18-buyer-accounts.sql). It pre-fills
 * checkout on ANY form for a signed-in buyer and is edited from the
 * "Saved information" section of the unified account Settings.
 *
 * Predictability rules (the whole point of the feature):
 *  - Prefill is a starting state only. Every prefilled value stays
 *    editable at checkout, and editing at checkout NEVER writes back
 *    to the profile.
 *  - The profile is written in exactly one place: the Settings save.
 *    An earlier fill-if-empty stamp in the submit route copied a
 *    signed-in buyer's just-entered order details into an empty saved
 *    record; the launch test showed a booth OWNER's test-order details
 *    ("Goal Check", a guest name and address typed for a test) landing
 *    in his profile and pre-filling every later checkout on every
 *    booth (LAUNCH-TEST-2026-12-18 #23/#28). The stamp was removed:
 *    checkout never writes the profile, full stop.
 * Everything here is pure (parse / map / split), so the mapping is
 * unit-testable without a database.
 */

/** The shipping address, in exactly the checkout address-record shape. */
export interface SavedAddress {
  name: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postal: string;
  country: string;
}

export interface SavedBuyerInfo {
  full_name: string;
  /** The email checkouts prefill as the contact; defaults to the account email. */
  email: string;
  phone: string;
  address: SavedAddress | null;
}

export const EMPTY_SAVED_ADDRESS: SavedAddress = {
  name: "",
  line1: "",
  line2: "",
  city: "",
  state: "",
  postal: "",
  country: "",
};

export const EMPTY_SAVED_BUYER_INFO: SavedBuyerInfo = {
  full_name: "",
  email: "",
  phone: "",
  address: null,
};

const ADDRESS_KEYS: (keyof SavedAddress)[] = [
  "name",
  "line1",
  "line2",
  "city",
  "state",
  "postal",
  "country",
];

function cleanString(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/**
 * Defensive read of the profiles.saved_buyer_info jsonb: anything
 * missing or garbled parses to the empty record (rows read before the
 * migration runs have no column at all, which arrives as undefined).
 */
export function parseSavedBuyerInfo(raw: unknown): SavedBuyerInfo {
  if (!raw || typeof raw !== "object") return { ...EMPTY_SAVED_BUYER_INFO };
  const r = raw as Record<string, unknown>;
  let address: SavedAddress | null = null;
  if (r.address && typeof r.address === "object") {
    const a = r.address as Record<string, unknown>;
    const parsed = { ...EMPTY_SAVED_ADDRESS };
    for (const key of ADDRESS_KEYS) parsed[key] = cleanString(a[key], 200);
    // An all-blank address object is no address at all.
    if (ADDRESS_KEYS.some((k) => parsed[k])) address = parsed;
  }
  return {
    full_name: cleanString(r.full_name, 200),
    email: cleanString(r.email, 200),
    phone: cleanString(r.phone, 100),
    address,
  };
}

/** True when the record carries nothing worth pre-filling or keeping. */
export function savedInfoIsEmpty(info: SavedBuyerInfo): boolean {
  if (info.full_name || info.email || info.phone) return false;
  if (info.address && ADDRESS_KEYS.some((k) => info.address![k])) return false;
  return true;
}

/** "Mary Jane Watson" -> { first: "Mary", last: "Jane Watson" }. */
export function splitFullName(fullName: string): { first: string; last: string } {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

/**
 * The checkout prefill both renderers consume (the group-buy form and
 * the storefront checkout share one buyer-field shape: first/last
 * name, a single contact field, and the address record). The single
 * contact field takes, in order: the saved email (it is the order's
 * claim key), the saved phone (a buyer who saved phone-only meant
 * it), and finally the account email - the saved email's documented
 * default, so a first-run signed-in checkout still attributes the
 * order to the account. The address comes back as a fresh record the
 * renderer owns - mutating it at checkout can never reach the stored
 * profile.
 */
export interface CheckoutPrefill {
  first_name: string;
  last_name: string;
  contact: string;
  address: Record<string, string>;
}

export function checkoutPrefill(
  info: SavedBuyerInfo,
  accountEmail?: string | null,
): CheckoutPrefill {
  const { first, last } = splitFullName(info.full_name);
  const address: Record<string, string> = {};
  if (info.address) {
    for (const key of ADDRESS_KEYS) address[key] = info.address[key] ?? "";
    if (!address.name && info.full_name) address.name = info.full_name;
  }
  return {
    first_name: first,
    last_name: last,
    contact: info.email || info.phone || (accountEmail ?? ""),
    address,
  };
}
