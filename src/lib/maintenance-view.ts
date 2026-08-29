import { formatCalendarDate, formatCurrency } from "./format";
import { maintenanceServiceLabel, maintenanceTypeLabel } from "./labels";
import type { MaintenanceRow } from "@/components/organisms/maintenance-list";

/** Build a display row for the MaintenanceList from a maintenance-ish object. */
export function maintenanceRow(
  m: {
    id: string;
    type: string;
    performedAt: Date;
    services: string[];
    serviceDetails?: Record<string, string> | null;
    cost: number | null;
    mileage?: number | null;
    provider?: string | null;
    rentalId: string | null;
  },
  subtitle: string | null = null,
): MaintenanceRow {
  const km =
    m.mileage != null ? `${m.mileage.toLocaleString("pt-BR")} km` : null;
  const extra = [km, m.provider || null].filter(Boolean).join(" · ") || null;
  return {
    id: m.id,
    href: `/gestao/manutencoes/${m.id}`,
    typeLabel: maintenanceTypeLabel(m.type),
    dateLabel: formatCalendarDate(m.performedAt),
    services: m.services
      .map((code) => {
        const detail = m.serviceDetails?.[code];
        const label = maintenanceServiceLabel(code);
        return detail ? `${label} (${detail})` : label;
      })
      .join(", "),
    cost: m.cost != null ? formatCurrency(m.cost) : null,
    extra,
    subtitle,
    inRental: Boolean(m.rentalId),
  };
}

/**
 * Vehicle odometer = the most recent km reading across sources (vistoria by its
 * createdAt, manutenção by its performedAt). Records without km are already
 * excluded upstream, so a retroactive maintenance never overrides a newer read.
 */
export function pickLatestMileage(
  ...readings: ({ mileage: number; at: Date } | null)[]
): number | null {
  let best: { mileage: number; at: Date } | null = null;
  for (const r of readings) {
    if (r && (!best || r.at > best.at)) best = r;
  }
  return best?.mileage ?? null;
}

/** Today in Brasília as YYYY-MM-DD (for date-input defaults). */
export function todayInputDate(): string {
  return new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Sao_Paulo",
  });
}
