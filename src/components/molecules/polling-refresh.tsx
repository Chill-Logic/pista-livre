"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Time-based fallback poller: while `active`, refreshes the route on an interval.
 * Each refresh re-runs the server component (which reconciles pending items by
 * read-back), so settlement doesn't depend on the provider webhook arriving. It
 * stops on its own once `active` turns false (nothing left processing).
 */
export function PollingRefresh({
  active,
  intervalMs = 20000,
}: {
  active: boolean;
  intervalMs?: number;
}) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(t);
  }, [active, intervalMs, router]);
  return null;
}
