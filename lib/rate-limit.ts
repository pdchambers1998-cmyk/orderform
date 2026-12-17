/**
 * Minimal in-memory rate limiter for the public submission endpoint.
 *
 * NOTE: this is per-instance in-memory state. On Vercel each serverless
 * instance keeps its own map, so this blunts casual abuse from a single
 * client but is NOT a hard global limit. For production-grade limiting,
 * swap this for Upstash Redis (@upstash/ratelimit) or a Supabase table
 * keyed by (ip, minute). The honeypot field on the public form is the
 * first line of defense; this is the second.
 */

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 10; // 10 submissions per IP per minute is generous for a group buy

const hits = new Map<string, number[]>();

export function isRateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > MAX_PER_WINDOW;
}
