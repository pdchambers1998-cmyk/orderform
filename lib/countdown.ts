/**
 * Countdown Timer block math (P1-9 tranche 1; BACKEND-PARITY.md item 9,
 * audit §3). Pure and shared: the builder's live preview, both buyer
 * renderers, and save validation all agree through these functions.
 *
 * The seller picks a wall-clock Target Date + Target Time in one of the
 * audit's named zones. The zone list is fixed (the audit's list, in the
 * audit's order); each entry maps to the IANA zone whose rules produce
 * that wall clock, so "CT" follows America/Chicago DST and "Arizona MST"
 * stays on Phoenix's no-DST clock. Converting wall time to an instant
 * uses the Intl offset trick: format a guess instant in the zone, compare
 * its wall reading with the target, and shift by the difference (two
 * passes settle DST boundaries).
 */

export interface CountdownTimezone {
  /** Stored value on the block (the audit's label). */
  value: string;
  label: string;
  iana: string;
}

export const COUNTDOWN_TIMEZONES: CountdownTimezone[] = [
  { value: "ET", label: "ET", iana: "America/New_York" },
  { value: "CT", label: "CT", iana: "America/Chicago" },
  { value: "MT", label: "MT", iana: "America/Denver" },
  { value: "Arizona MST", label: "Arizona MST", iana: "America/Phoenix" },
  { value: "PT", label: "PT", iana: "America/Los_Angeles" },
  { value: "AKT", label: "AKT", iana: "America/Anchorage" },
  { value: "HST", label: "HST", iana: "Pacific/Honolulu" },
  { value: "UTC", label: "UTC", iana: "UTC" },
  { value: "London", label: "London", iana: "Europe/London" },
  { value: "Paris", label: "Paris", iana: "Europe/Paris" },
  { value: "Berlin", label: "Berlin", iana: "Europe/Berlin" },
  { value: "Tokyo", label: "Tokyo", iana: "Asia/Tokyo" },
  { value: "Sydney", label: "Sydney", iana: "Australia/Sydney" },
];

/** The exact buyer-facing text when no target is set (audit §3). */
export const COUNTDOWN_UNSET_TEXT = "Set a target date and time in the builder.";

export function countdownTimezone(value: string | undefined | null): CountdownTimezone | null {
  if (!value) return null;
  return COUNTDOWN_TIMEZONES.find((t) => t.value === value) ?? null;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

export function isValidCountdownDate(date: string | undefined | null): boolean {
  if (!date) return false;
  const m = DATE_RE.exec(date);
  if (!m) return false;
  const month = Number(m[2]);
  const day = Number(m[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

export function isValidCountdownTime(time: string | undefined | null): boolean {
  if (!time) return false;
  const m = TIME_RE.exec(time);
  if (!m) return false;
  return Number(m[1]) <= 23 && Number(m[2]) <= 59;
}

/** Wall-clock parts of an instant as read in an IANA zone. */
function wallParts(instantMs: number, iana: string): Record<string, number> {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: iana,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instantMs));
  const out: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out;
}

function wallAsUtcMs(p: Record<string, number>): number {
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
}

/**
 * The UTC instant (ms) of a wall-clock date+time in the named zone, or
 * null when any part is missing/invalid. Two refinement passes: the first
 * corrects the bulk offset, the second settles instants near a DST jump.
 */
export function countdownTargetMs(
  date: string | undefined | null,
  time: string | undefined | null,
  tzValue: string | undefined | null,
): number | null {
  const tz = countdownTimezone(tzValue);
  if (!tz || !isValidCountdownDate(date) || !isValidCountdownTime(time)) return null;
  const dm = DATE_RE.exec(date as string) as RegExpExecArray;
  const tm = TIME_RE.exec(time as string) as RegExpExecArray;
  const targetWall = Date.UTC(
    Number(dm[1]),
    Number(dm[2]) - 1,
    Number(dm[3]),
    Number(tm[1]),
    Number(tm[2]),
    Number(tm[3] ?? 0),
  );
  let guess = targetWall;
  for (let i = 0; i < 2; i++) {
    const readBack = wallAsUtcMs(wallParts(guess, tz.iana));
    const diff = targetWall - readBack;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

/**
 * The variant SALE panel's convention (P1-10, audit §4): sale end
 * date + time are entered as America/Chicago wall clock ("Times in
 * America/Chicago") and stored as an instant. These two helpers are
 * the panel's conversions, built on the same Intl machinery as the
 * countdown target math above.
 */
export function chicagoInstantMs(
  date: string | undefined | null,
  time: string | undefined | null,
): number | null {
  return countdownTargetMs(date, time, "CT");
}

/** An instant read back as Chicago wall-clock "YYYY-MM-DD" + "HH:MM" for the SALE panel inputs. */
export function chicagoDateTime(
  iso: string | null | undefined,
): { date: string; time: string } | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  const p = wallParts(ms, "America/Chicago");
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    time: `${pad(p.hour % 24)}:${pad(p.minute)}`,
  };
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** True once the target has passed; parts are all zero then. */
  expired: boolean;
}

/** Break the remaining time into the four canvas boxes. Never negative. */
export function countdownParts(targetMs: number, nowMs: number): CountdownParts {
  const remaining = targetMs - nowMs;
  if (remaining <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const totalSeconds = Math.floor(remaining / 1000);
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    expired: false,
  };
}
