import { NextResponse } from "next/server";
import { prisma } from "@/infra/db/prisma";
import { activeRentalsWithoutSignedContract } from "@/infra/rentals/unsigned-contracts";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { loadBalances } from "../finance/balances-dto";
import { defaultAnalysisPeriod } from "@/core/analytics/maintenance-analysis";
import { todayISOInBrasilia } from "@/core/shared/date";
import { loadMaintenanceAnalysis } from "@/infra/analytics/maintenance-analysis-source";

export const OPTIONS = preflight;

/**
 * Fleet counts with the same rule as the vehicles filter: rented = has an
 * ACTIVE rental; available = AVAILABLE and no active rental (the status column
 * may lag behind the rental).
 */
async function fleetByRental() {
  const count = async (filter: object) =>
    (await container.vehicles.list({ page: 1, pageSize: 1, ...filter })).total;
  const [rented, available] = await Promise.all([
    count({ rented: true }),
    count({ status: "AVAILABLE", rented: false }),
  ]);
  return { rented, available };
}

/**
 * GET /api/v1/dashboard → everything the gestão painel shows, as data:
 * analytics (fleet, maintenance, inspections, monthly series, ranking),
 * delinquency, CRM funnel, today's birthdays, the account balances and the
 * active rentals without a signed contract, and the maintenance rate of the
 * last 12 months (the totals of GET /maintenances/analysis).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const [analytics, delinquency, funnel, birthdays, balances, fleet, unsignedRentals, maintenanceRate] =
    await Promise.all([
      container.analytics.getDashboard(),
      container.billing.getDelinquencyStats(),
      container.crm.funnel(),
      container.birthdays.today(),
      loadBalances(),
      fleetByRental(),
      activeRentalsWithoutSignedContract(prisma),
      loadMaintenanceAnalysis({
        dimension: null,
        ...defaultAnalysisPeriod(todayISOInBrasilia()),
      }),
    ]);

  return NextResponse.json({
    analytics: { ...analytics, fleet: { ...analytics.fleet, ...fleet } },
    delinquency,
    funnel,
    birthdays,
    balances,
    /** Active rentals with no signed contract (the "Hoje" panel). */
    unsignedRentals,
    /** Maintenance rate, last 12 months: {from, to, totals, kmCoverage}. */
    maintenanceRate: {
      from: maintenanceRate.from,
      to: maintenanceRate.to,
      totals: maintenanceRate.totals,
      kmCoverage: maintenanceRate.kmCoverage,
    },
  });
});
