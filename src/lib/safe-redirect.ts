/**
 * Normalize a post-login destination into a SAME-ORIGIN path, defeating open
 * redirects. Accepts the `callbackUrl` Auth.js produces (an absolute URL) or a
 * bare path. Any absolute URL is reduced to its path+query — the origin is
 * discarded — so an attacker-supplied external host can never leak through.
 */
export function safeInternalPath(
  value: FormDataEntryValue | string | null | undefined,
  fallback = "/gestao",
): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return fallback;

  // Absolute URL → keep only path + query, dropping the origin.
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      return url.pathname + url.search;
    } catch {
      return fallback;
    }
  }

  // Relative path: must be a clean single-slash absolute path (block
  // protocol-relative "//host" and backslash tricks).
  if (raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\")) {
    return raw;
  }

  return fallback;
}
