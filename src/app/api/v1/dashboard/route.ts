import { NextResponse } from "next/server";
import { prisma } from "@/infra/db/prisma";
import { activeRentalsWithoutSignedContract } from "@/infra/rentals/unsigned-contracts";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { loadBalances } from "../finance/balances-dto";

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
 * active rentals without a signed contract.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const [analytics, delinquency, funnel, birthdays, balances, fleet, unsignedRentals] =
    await Promise.all([
      container.analytics.getDashboard(),
      container.billing.getDelinquencyStats(),
      container.crm.funnel(),
      container.birthdays.today(),
      loadBalances(),
      fleetByRental(),
      activeRentalsWithoutSignedContract(prisma),
    ]);

  return NextResponse.json({
    analytics: { ...analytics, fleet: { ...analytics.fleet, ...fleet } },
    delinquency,
    funnel,
    birthdays,
    balances,
    /** Active rentals with no signed contract (the "Hoje" panel). */
    unsignedRentals,
  });
});
