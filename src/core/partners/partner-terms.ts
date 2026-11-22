import type { PartnerContract } from "./partner.entity";

/**
 * What the partner agrees to: the contract's terms and its vehicles, in a
 * canonical shape. A proposal freezes it; activating requires the accepted
 * version to be EXACTLY the current one (a term changed since = a new proposal).
 * The situation, the end of an active contract and the notes are not terms.
 */
export function termsSnapshot(c: PartnerContract) {
  return {
    type: c.type,
    contributionType: c.contributionType,
    contributionAmount: c.contributionAmount,
    contributionDate: c.contributionDate,
    shareBase: c.shareBase,
    sharePercent: c.sharePercent,
    adminFeePercent: c.adminFeePercent,
    adminFeeFixed: c.adminFeeFixed,
    // Only when FIXED: a version frozen before the mode existed must still
    // match a contract that stayed on the share of the revenue.
    ...(c.payoutMode === "FIXED"
      ? {
          payoutMode: c.payoutMode,
          fixedPayout: c.fixedPayout,
          maintenanceFeePercent: c.maintenanceFeePercent,
          ...(c.maintenanceMode ? { maintenanceMode: c.maintenanceMode } : {}),
        }
      : {}),
    payoutFrequency: c.payoutFrequency,
    payoutDay: c.payoutDay,
    payoutWeekday: c.payoutWeekday,
    costs: {
      maintenance: c.costs.maintenance,
      insurance: c.costs.insurance,
      tracker: c.costs.tracker,
      taxes: c.costs.taxes,
      fines: c.costs.fines,
    },
    startDate: c.startDate,
    endDate: c.endDate,
    vehicles: c.vehicles
      .filter((v) => !v.leftAt)
      .map((v) => ({
        vehicleId: v.vehicleId,
        acquisitionValue: v.acquisitionValue,
        offerRate: v.offerRate,
        offerRatePeriod: v.offerRatePeriod,
        // Both recurrences offered: they go in too. One only = the pair above,
        // as before (versions frozen earlier keep matching).
        ...(v.offerWeekly != null && v.offerMonthly != null
          ? { offerWeekly: v.offerWeekly, offerMonthly: v.offerMonthly }
          : {}),
        joinedAt: v.joinedAt,
      }))
      .sort((a, b) => a.vehicleId.localeCompare(b.vehicleId)),
  };
}

export type PartnerTerms = ReturnType<typeof termsSnapshot>;

/** JSON with the object keys sorted at every level (jsonb reorders them). */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** Same terms? Compared canonically: the frozen version comes back from jsonb with its keys reordered. */
export function sameTerms(a: PartnerTerms, b: unknown): boolean {
  return canonical(a) === canonical(b);
}
