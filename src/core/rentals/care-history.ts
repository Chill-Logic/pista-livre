import type { Maintenance } from "../maintenances/maintenance.entity";

/**
 * Oil every 1.000 km (05/12/2026, Karina): a gap above this between two
 * changes — or between the last change and the latest km we know — is
 * highlighted in the care history. Only a highlight: no charge, no notice.
 */
export const OIL_CHANGE_INTERVAL_KM = 1000;

/** An oil change = a maintenance with the fluids service (FLUIDS). */
export function isOilChange(m: Pick<Maintenance, "services">): boolean {
  return m.services.includes("FLUIDS");
}

export interface OilChangeRow {
  id: string;
  performedAt: Date;
  mileage: number | null;
  /** He registered it in the portal (null-staff = the team did it). */
  byCustomer: boolean;
  /** Km since the previous change with km (null = first or no km). */
  kmSincePrevious: number | null;
  daysSincePrevious: number | null;
  /** kmSincePrevious above OIL_CHANGE_INTERVAL_KM. */
  late: boolean;
}

export interface OilSummary {
  /** Oldest first (the order the gaps make sense in). */
  changes: OilChangeRow[];
  /** The highest km seen in any record of the rental (null = none). */
  lastKnownMileage: number | null;
  lastKnownMileageAt: Date | null;
  /** Km run since the last change, by the latest km we know. */
  kmSinceLastChange: number | null;
  /** kmSinceLastChange above the interval: overdue by what we know. */
  overdue: boolean;
  /** How many gaps were above the interval. */
  lateCount: number;
}

const DAY = 86_400_000;

/**
 * The oil-change history of a rental, from its maintenances and every km
 * reading we have (inspections, requests, maintenances). Pure.
 */
export function oilSummary(
  maintenances: Pick<Maintenance, "id" | "performedAt" | "mileage" | "services" | "performedByCustomerId">[],
  readings: { mileage: number | null; at: Date }[],
): OilSummary {
  const changes = maintenances
    .filter(isOilChange)
    .sort((a, b) => a.performedAt.getTime() - b.performedAt.getTime() || (a.mileage ?? 0) - (b.mileage ?? 0));

  let previous: (typeof changes)[number] | null = null;
  const rows: OilChangeRow[] = changes.map((m) => {
    const km =
      previous?.mileage != null && m.mileage != null ? m.mileage - previous.mileage : null;
    const days = previous ? Math.round((m.performedAt.getTime() - previous.performedAt.getTime()) / DAY) : null;
    previous = m;
    return {
      id: m.id,
      performedAt: m.performedAt,
      mileage: m.mileage,
      byCustomer: Boolean(m.performedByCustomerId),
      kmSincePrevious: km,
      daysSincePrevious: days,
      late: km != null && km > OIL_CHANGE_INTERVAL_KM,
    };
  });

  let last: { mileage: number; at: Date } | null = null;
  for (const r of [...readings, ...maintenances.map((m) => ({ mileage: m.mileage, at: m.performedAt }))]) {
    if (r.mileage == null) continue;
    if (!last || r.mileage > last.mileage) last = { mileage: r.mileage, at: r.at };
  }
  const lastChangeKm = [...rows].reverse().find((r) => r.mileage != null)?.mileage ?? null;
  const kmSinceLastChange =
    last && lastChangeKm != null ? Math.max(0, last.mileage - lastChangeKm) : null;

  return {
    changes: rows,
    lastKnownMileage: last?.mileage ?? null,
    lastKnownMileageAt: last?.at ?? null,
    kmSinceLastChange,
    overdue: kmSinceLastChange != null && kmSinceLastChange > OIL_CHANGE_INTERVAL_KM,
    lateCount: rows.filter((r) => r.late).length,
  };
}
