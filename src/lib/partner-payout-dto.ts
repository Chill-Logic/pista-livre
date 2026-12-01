/**
 * The payout statement as JSON (calendar days as YYYY-MM-DD, payer labels and
 * the plain-text summary). Shared by the API route and the AI tool — no
 * `next/*` here.
 */
import {
  PAYOUT_PERIOD_LABELS,
  partnerPayoutSummary,
  periodText,
  type PartnerPayoutStatement,
} from "@/core/partners/partner-payout";
import { MAINTENANCE_PAYER_LABELS } from "@/lib/labels";

const day = (d: Date) => d.toISOString().slice(0, 10);

export function partnerPayoutDto(s: PartnerPayoutStatement, header: { code: string; partnerName: string }) {
  return {
    ...s,
    from: day(s.from),
    through: day(s.through),
    vehicles: s.vehicles.map((v) => ({
      ...v,
      rentals: v.rentals.map((r) => ({
        ...r,
        periods: r.periods.map((p) => ({
          ...p,
          from: day(p.from),
          through: day(p.through),
          label: PAYOUT_PERIOD_LABELS[p.kind],
          text: periodText(p),
        })),
      })),
      maintenances: v.maintenances.map((m) => ({
        ...m,
        performedAt: day(m.performedAt),
        payerLabel: MAINTENANCE_PAYER_LABELS[m.payer],
      })),
    })),
    summaryText: partnerPayoutSummary(s, header),
  };
}
