/**
 * What a partner may see: only what touches one of their motorcycles WHILE it
 * was in a contract with them (from `joinedAt` to `leftAt`, or today). The
 * customer belongs to the company: a rental of the same customer on another
 * motorcycle, or before the motorcycle joined, is not the partner's.
 * Calendar days as YYYY-MM-DD (they compare as strings).
 */
export interface PartnerWindow {
  vehicleId: string;
  from: string;
  /** null = still in the contract. */
  to: string | null;
}

/** The part of [start, end] (end null = ongoing) inside the windows of its vehicle, or null. */
export function visibleSpan(
  windows: readonly PartnerWindow[],
  vehicleId: string,
  start: string,
  end: string | null,
): { from: string; to: string | null } | null {
  type Span = { from: string; to: string | null };
  let span = null as Span | null;
  for (const w of windows) {
    if (w.vehicleId !== vehicleId) continue;
    const from = start > w.from ? start : w.from;
    const to = end === null ? w.to : w.to === null ? end : end < w.to ? end : w.to;
    if (to !== null && to < from) continue;
    // Several windows on one vehicle (left and came back): the widest span.
    if (!span) span = { from, to };
    else {
      span = {
        from: from < span.from ? from : span.from,
        to: span.to === null || to === null ? null : to > span.to ? to : span.to,
      };
    }
  }
  return span;
}

/** Is a day (a charge's due date, a maintenance) inside the vehicle's windows? */
export function isVisibleDay(windows: readonly PartnerWindow[], vehicleId: string, day: string): boolean {
  return windows.some((w) => w.vehicleId === vehicleId && day >= w.from && (w.to === null || day <= w.to));
}
