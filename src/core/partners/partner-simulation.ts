import { CONTRACT_PERIODS_PER_MONTH, CONTRACT_WEEKS_PER_MONTH } from "../shared/period-conversions";
import type { RatePeriod } from "../vehicles/vehicle.entity";
import {
  PARTNER_COSTS,
  type PartnerContractType,
  type PartnerCost,
  type PartnerCostPayer,
  type PartnerMaintenanceMode,
  type PartnerPayoutFrequency,
  type PartnerPayoutMode,
  type PartnerShareBase,
} from "./partner.entity";

/**
 * Months of rent a period is worth (contract convention, see
 * core/shared/period-conversions.ts): a week is 52/12 of a month; a day
 * counts 26 days (Sunday doesn't charge).
 */
export const PERIODS_PER_MONTH: Record<RatePeriod, number> = CONTRACT_PERIODS_PER_MONTH;

/** Repasses in a month by frequency (contract convention). */
const PAYOUTS_PER_MONTH: Record<PartnerPayoutFrequency, number> = {
  WEEKLY: CONTRACT_WEEKS_PER_MONTH,
  BIWEEKLY: CONTRACT_WEEKS_PER_MONTH / 2,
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
  /** FIXED: the X% of the maintenance rule. */
  maintenanceFeePercent?: number | null;
  /** FIXED: X% of the real cost (COST_SHARE, default) or the cost + X% (COST_PLUS_FEE). */
  maintenanceMode?: PartnerMaintenanceMode | null;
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
  /** FIXED: the owner's part of the month's maintenance, off the payout (0 otherwise). */
  maintenanceFee: number;
  /** FIXED: what the maintenance really cost in the month (the company pays the shop). */
  maintenanceCost: number;
  /** The owner's costs that come off their part (FIXED: without the taxes they pay directly). */
  partnerDeductions: number;
  /** FIXED: the company's fee taken off the payout (adminFeePercent of it; 0 otherwise). */
  payoutFee: number;
  /** FIXED: the deductions passed the payout — the difference carries to the next payout (0 otherwise). */
  carryOver: number;
  /** The partner's share before the costs that are theirs. */
  partnerGross: number;
  /** What the partner receives in the month (never below 0: see carryOver). */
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
 * - FIXED (management, or an investment since 22/11): the partner gets a
 *   fixed amount per vehicle (a CAP) minus the company's fee on it (%), pro
 *   rata of the days rented, minus their part of the month's REAL maintenance
 *   (X% of it, or the cost + X%) and the costs that are theirs (e.g. the
 *   insurance, in full); IPVA/licensing is paid by the owner directly (not
 *   off the payout). A negative month pays 0 and carries the rest over. The
 *   company keeps what the renters paid above the payout.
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
  let maintenanceCost = 0;
  let carryOver = 0;
  let partnerDeductions = costsByPayer.PARTNER;
  let partnerGross = 0;
  let partnerNet = 0;
  let companyNet = 0;
  let payoutFee = 0;
  if (input.payoutMode === "FIXED") {
    // The cap: per vehicle, proportional to the days rented (the occupancy),
    // minus the company's fee on it (5% of R$ 1.000 → R$ 950, the Italo deal).
    const cap = Math.max(0, input.fixedPayout ?? 0) * vehicleCount * occupancy;
    payoutFee = cap * (Math.max(0, input.adminFeePercent ?? 0) / 100);
    partnerGross = cap - payoutFee;
    // The company does the maintenance and pays the shop; the owner bears X%
    // of that cost — or the whole cost plus X% (the contract says which).
    maintenanceCost = costs.find((c) => c.cost === "maintenance")?.amount ?? 0;
    const pct = Math.max(0, input.maintenanceFeePercent ?? 0) / 100;
    maintenanceFee = input.maintenanceMode === "COST_PLUS_FEE" ? maintenanceCost * (1 + pct) : maintenanceCost * pct;
    // The owner's other costs come off the payout (the company pays and
    // deducts) — except the taxes, which the owner pays directly once a year.
    const ownerCosts = costs
      .filter((c) => c.payer === "PARTNER" && c.cost !== "maintenance" && c.cost !== "taxes")
      .reduce((sum, c) => sum + c.amount, 0);
    const companyPays = costs
      .filter((c) => c.cost !== "maintenance" && c.payer !== "RENTER" && !(c.payer === "PARTNER" && c.cost === "taxes"))
      .reduce((sum, c) => sum + c.amount, 0);
    partnerDeductions = ownerCosts;
    const due = partnerGross - maintenanceFee - ownerCosts;
    partnerNet = Math.max(0, due);
    carryOver = Math.max(0, -due);
    base = revenue;
    adminFee = revenue - partnerGross;
    // What the renters paid, minus the shop, the bills the company paid and
    // the payout; the owner's carried balance comes back on a later payout.
    companyNet = revenue - maintenanceCost - companyPays - partnerNet + carryOver;
  } else if (input.type === "INVESTMENT") {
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
    payoutFee: cents(payoutFee),
    maintenanceFee: cents(maintenanceFee),
    maintenanceCost: cents(maintenanceCost),
    carryOver: cents(carryOver),
    partnerDeductions: cents(partnerDeductions),
    partnerGross: cents(partnerGross),
    partnerNet: cents(partnerNet),
    companyNet: cents(companyNet),
    payoutsPerMonth: cents(payoutsPerMonth),
    partnerPerPayout: cents(partnerNet / payoutsPerMonth),
  };
}
