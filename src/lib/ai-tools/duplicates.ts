/**
 * "Is this the same record again?" — the rules the AI write tools use before
 * proposing (two partners telling the same story, an import run twice).
 * Pure, so they're tested without a database.
 */

/** How close (days) two maintenances must be to count as "parecida". */
export const SIMILAR_WINDOW_DAYS = 3;

/**
 * Same vehicle (the caller filters), a few days apart, and the same cost or
 * a shared service = similar; same day AND same cost = exact (refused
 * unless the person says it's another one).
 */
export function similarMaintenance(
  wanted: { performedAt: Date; cost: number | null; services: string[] },
  existing: { performedAt: Date; cost: number | null; services: string[] },
): "exact" | "similar" | null {
  const days = Math.abs(wanted.performedAt.getTime() - existing.performedAt.getTime()) / 86_400_000;
  if (days > SIMILAR_WINDOW_DAYS) return null;
  const sameCost = wanted.cost != null && existing.cost != null && Math.abs(wanted.cost - existing.cost) < 0.005;
  if (days < 1 && sameCost) return "exact";
  if (sameCost || wanted.services.some((s) => existing.services.includes(s))) return "similar";
  return null;
}

/** Same customer (the caller filters), origin, amount and day = the same debt. */
export function sameDebt(
  wanted: { origin: string; amount: number; incurredAt: Date },
  existing: { origin: string; amount: number; incurredAt: Date },
): boolean {
  return (
    wanted.origin === existing.origin &&
    Math.abs(wanted.amount - existing.amount) < 0.005 &&
    wanted.incurredAt.getTime() === existing.incurredAt.getTime()
  );
}

/**
 * A one-off expense on the same vehicle (the caller filters) with the same
 * amount: the same day = exact (refused unless the person says it's another
 * one); a few days apart = similar (shown in the preview).
 */
export function similarExpense(
  wanted: { paidAt: Date; amount: number },
  existing: { paidAt: Date; amount: number },
): "exact" | "similar" | null {
  if (Math.abs(wanted.amount - existing.amount) >= 0.005) return null;
  const days = Math.abs(wanted.paidAt.getTime() - existing.paidAt.getTime()) / 86_400_000;
  if (days < 1) return "exact";
  return days <= SIMILAR_WINDOW_DAYS ? "similar" : null;
}
