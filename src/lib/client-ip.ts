/**
 * The visitor's IP as Railway's edge saw it. Railway is the only proxy in
 * front of us: it sets `X-Real-IP` and appends the address it received to the
 * END of `X-Forwarded-For`. The FIRST entry of X-Forwarded-For is whatever the
 * client sent — reading it (as we did until 1.98.0) lets anyone pick a new IP
 * per request and slip past the per-IP limits. So: X-Real-IP, else the LAST
 * hop of X-Forwarded-For. Returns null when nothing usable came.
 */
export function clientIp(headers: Headers): string | null {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const hops = headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  const last = hops?.[hops.length - 1];
  return last ? last.slice(0, 64) : null;
}
