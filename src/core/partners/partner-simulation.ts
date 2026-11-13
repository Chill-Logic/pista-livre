import type { RatePeriod } from "../vehicles/vehicle.entity";
import {
  PARTNER_COSTS,
  type PartnerContractType,
  type PartnerCost,
  type PartnerCostPayer,
  type PartnerPayoutFrequency,
  type PartnerPayoutMode,
  type PartnerShareBase,
} from "./partner.entity";

/**
 * Months of rent a period is worth: a week is 52/12 of a month; a day counts
 * 26 days (Sunday doesn't charge, the house rule for daily rentals).
 */
export const PERIODS_PER_MONTH: Record<RatePeriod, number> = {
  DAILY: 26,
  WEEKLY: 52 / 12,
  MONTHLY: 1,
  YEARLY: 1 / 12,
};

/** Repasses in a month by frequency. */
const PAYOUTS_PER_MONTH: Record<PartnerPayoutFrequency, number> = {
  WEEKLY: 52 / 12,
  BIWEEKLY: 26 / 12,
  MONTHLY: 1,
};

export interface PartnerSimulationInput {
  type: PartnerContractType;
  shareBase: PartnerShareBase | null;
  /** % of the base that is the partner's (investment). */
  sharePercent: number | null;
  /** Management: % of the revenue that is the company's, and/or a fixed amount per vehicle per month. */
  adminFeePercent: number | null;
  adminFeeFixed: number | null;
  /** Management: SHARE (default) or FIXED payout per vehicle. */
  payoutMode?: PartnerPayoutMode;
  /** FIXED: per vehicle per month, before the occupancy. */
  fixedPayout?: number | null;
  /** FIXED: % of the payout withheld for maintenance. */
  maintenanceFeePercent?: number | null;
  payoutFrequency: PartnerPayoutFrequency;
  costs: Record<PartnerCost, PartnerCostPayer>;
  /** Groups of vehicles renting at the same price. */
  vehicles: { count: number; rate: number; ratePeriod: RatePeriod }[];
  /** % of the time the vehicles are rented (100 = always). */
  occupancyPercent: number;
  /** Each cost per vehicle per MONTH (taxes: the year's total ÷ 12, done by the caller). */
  monthlyCosts: Record<PartnerCost, number>;
}

export interface PartnerSimulation {
  vehicleCount: number;
  /** Rent received in a month (with the occupancy). */
  revenue: number;
  /** Per cost: the month's total and who pays it. */
  costs: { cost: PartnerCost; amount: number; payer: PartnerCostPayer }[];
  costsByPayer: Record<PartnerCostPayer, number>;
  /** What the partner's % is taken from (investment), or the company's fee (management). */
  base: number;
  adminFee: number;
  /** FIXED: the maintenance fee withheld from the payout (0 otherwise). */
  maintenanceFee: number;
  /** The partner's share before the costs that are theirs. */
  partnerGross: number;
  /** What the partner receives in the month. */
  partnerNet: number;
  /** What stays with the company after its costs. */
  companyNet: number;
  payoutsPerMonth: number;
  /** Each payout (partnerNet ÷ payouts in the month). */
  partnerPerPayout: number;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * A month of a partner contract, as the contract text says it:
 * - investment on REVENUE: the partner gets the % of what the renters paid,
 *   minus the costs that are the partner's;
 * - investment on PROFIT: the costs (all but the renter's) come out first,
 *   then the partner gets the % of what's left (no cost is the partner's);
 * - management (SHARE): the company keeps its fee (% of the revenue and/or
 *   fixed per vehicle) and pays its costs; the owner gets the rest minus their costs;
 * - management (FIXED): the owner gets a fixed amount per vehicle, pro rata of
 *   the days rented, minus the maintenance fee (%) and their costs; the company
 *   keeps what the renters paid above it.
 * Simulation only (nothing is saved); the real payout follows what was paid.
 */
export function simulatePartnerContract(input: PartnerSimulationInput): PartnerSimulation {
  const occupancy = Math.min(Math.max(input.occupancyPercent, 0), 100) / 100;
  const vehicleCount = input.vehicles.reduce((n, g) => n + Math.max(0, Math.floor(g.count)), 0);
  const revenue = input.vehicles.reduce(
    (sum, g) => sum + Math.max(0, Math.floor(g.count)) * Math.max(0, g.rate) * PERIODS_PER_MONTH[g.ratePeriod] * occupancy,
    0,
  );

  const costs = PARTNER_COSTS.map((cost) => ({
    cost,
    amount: Math.max(0, input.monthlyCosts[cost] ?? 0) * vehicleCount,
    payer: input.costs[cost],
  }));
  const costsByPayer: Record<PartnerCostPayer, number> = { COMPANY: 0, PARTNER: 0, RENTER: 0 };
  for (const c of costs) costsByPayer[c.payer] += c.amount;

  let base = 0;
  let adminFee = 0;
  let maintenanceFee = 0;
  let partnerGross = 0;
  let partnerNet = 0;
  let companyNet = 0;
  if (input.type === "INVESTMENT") {
    const pct = Math.max(0, input.sharePercent ?? 0) / 100;
    if (input.shareBase === "PROFIT") {
      // Every cost not the renter's comes out before the division.
      base = revenue - costsByPayer.COMPANY - costsByPayer.PARTNER;
      partnerGross = pct * base;
      partnerNet = partnerGross;
      companyNet = base - partnerGross;
    } else {
      base = revenue;
      partnerGross = pct * revenue;
      partnerNet = partnerGross - costsByPayer.PARTNER;
      companyNet = revenue - partnerGross - costsByPayer.COMPANY;
    }
  } else if (input.payoutMode === "FIXED") {
    // The owner's fixed amount per vehicle, proportional to the days rented
    // (the occupancy); the maintenance fee and the owner's costs come off it.
    // What the renters pay above the payout stays with the company.
    partnerGross = Math.max(0, input.fixedPayout ?? 0) * vehicleCount * occupancy;
    maintenanceFee = (Math.max(0, input.maintenanceFeePercent ?? 0) / 100) * partnerGross;
    base = revenue;
    partnerNet = partnerGross - maintenanceFee - costsByPayer.PARTNER;
    adminFee = revenue - partnerGross + maintenanceFee;
    companyNet = adminFee - costsByPayer.COMPANY;
  } else {
    adminFee =
      (Math.max(0, input.adminFeePercent ?? 0) / 100) * revenue +
      Math.max(0, input.adminFeeFixed ?? 0) * vehicleCount;
    base = revenue;
    partnerGross = revenue - adminFee;
    partnerNet = partnerGross - costsByPayer.PARTNER;
    companyNet = adminFee - costsByPayer.COMPANY;
  }

  const payoutsPerMonth = PAYOUTS_PER_MONTH[input.payoutFrequency];
  return {
    vehicleCount,
    revenue: cents(revenue),
    costs: costs.map((c) => ({ ...c, amount: cents(c.amount) })),
    costsByPayer: {
      COMPANY: cents(costsByPayer.COMPANY),
      PARTNER: cents(costsByPayer.PARTNER),
      RENTER: cents(costsByPayer.RENTER),
    },
    base: cents(base),
    adminFee: cents(adminFee),
    maintenanceFee: cents(maintenanceFee),
    partnerGross: cents(partnerGross),
    partnerNet: cents(partnerNet),
    companyNet: cents(companyNet),
    payoutsPerMonth: cents(payoutsPerMonth),
    partnerPerPayout: cents(partnerNet / payoutsPerMonth),
  };
}
