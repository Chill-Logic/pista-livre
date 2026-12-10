/**
 * Minimal in-process rate limiter (fixed window + optional lockout). Single Node
 * process on Railway, so an in-memory store is enough — no Redis dependency. It
 * lives on globalThis so it survives Next's multiple module graphs (same reason
 * the Socket.io registry does), and to keep state across dev hot-reloads.
 *
 * Two entry points cover our needs:
 *  - `hitRateLimit`  — counts EVERY call (e.g. DICT pix lookups); block on excess.
 *  - `peekRateLimit` + `recordFailure` + `clearRateLimit` — count only FAILURES
 *    (e.g. login attempts): check before verifying, penalize on wrong password,
 *    reset on success.
 *
 * Why it stays in memory (reviewed 2026-12-09, while idempotency and the
 * signature replay guard moved to Postgres): this is abuse protection only,
 * never correctness. Losing the counters on a restart, or two instances each
 * counting their own share, at worst lets an attacker try N× more before the
 * lockout — no record is duplicated or lost. A database round-trip on every
 * login and pix lookup would cost more than that risk. Move it to the
 * database (or Redis) only if the service ever runs behind many instances.
 */

interface Entry {
  count: number;
  /** When the counting window expires (ms epoch). */
  resetAt: number;
  /** When an active lockout ends (ms epoch), if any. */
  blockedUntil?: number;
}

const globalForRateLimit = globalThis as unknown as {
  __pistaLivreRateLimit?: Map<string, Entry>;
};

const store: Map<string, Entry> =
  globalForRateLimit.__pistaLivreRateLimit ??
  (globalForRateLimit.__pistaLivreRateLimit = new Map());

export interface RateLimitOptions {
  /** Max events allowed within the window before blocking. */
  limit: number;
  /** Counting window in milliseconds. */
  windowMs: number;
  /** Lockout duration once the limit is exceeded (defaults to windowMs). */
  blockMs?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Milliseconds until the caller may retry (only when !allowed). */
  retryAfterMs?: number;
}

/** Opportunistically drop expired entries so the map can't grow unbounded. */
function prune(now: number): void {
  if (store.size < 5000) return;
  for (const [key, entry] of store) {
    const done = entry.resetAt <= now && (entry.blockedUntil ?? 0) <= now;
    if (done) store.delete(key);
  }
}

/**
 * Count one event against `key`. Returns `allowed: false` (and how long to wait)
 * once the limit is exceeded within the window. Use for endpoints where every
 * call has a cost (e.g. an external lookup).
 */
export function hitRateLimit(
  key: string,
  opts: RateLimitOptions,
): RateLimitResult {
  const now = Date.now();
  prune(now);
  const entry = store.get(key);

  if (entry?.blockedUntil && entry.blockedUntil > now) {
    return { allowed: false, retryAfterMs: entry.blockedUntil - now };
  }

  if (!entry || entry.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + opts.windowMs });
    return { allowed: true };
  }

  entry.count += 1;
  if (entry.count > opts.limit) {
    entry.blockedUntil = now + (opts.blockMs ?? opts.windowMs);
    return { allowed: false, retryAfterMs: entry.blockedUntil - now };
  }
  return { allowed: true };
}

/** True if `key` is currently locked out (does NOT count an event). */
export function peekRateLimit(key: string): boolean {
  const entry = store.get(key);
  return !!entry?.blockedUntil && entry.blockedUntil > Date.now();
}

/**
 * Record one failure against `key` (e.g. a wrong password). Locks the key out
 * for `blockMs` once `limit` failures accumulate within the window.
 */
export function recordFailure(key: string, opts: RateLimitOptions): void {
  hitRateLimit(key, opts);
}

/** Clear a key's counter/lockout (e.g. after a successful login). */
export function clearRateLimit(key: string): void {
  store.delete(key);
}
