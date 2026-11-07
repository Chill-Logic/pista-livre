import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** Read-through balance that may be down or not configured → null, never 500. */
async function safeBalance(read: () => Promise<number | null | undefined>) {
  try {
    return (await read()) ?? null;
  } catch {
    return null;
  }
}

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
 * delinquency, CRM funnel, today's birthdays and the account balances.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const [analytics, delinquency, funnel, birthdays, asaas, bank, fleet] =
    await Promise.all([
      container.analytics.getDashboard(),
      container.billing.getDelinquencyStats(),
      container.crm.funnel(),
      container.birthdays.today(),
      safeBalance(() => container.billing.getBalance()),
      safeBalance(async () => (await container.bankReader.getBalance())?.available),
      fleetByRental(),
    ]);

  return NextResponse.json({
    analytics: { ...analytics, fleet: { ...analytics.fleet, ...fleet } },
    delinquency,
    funnel,
    birthdays,
    balances: {
      asaas,
      bank,
      // null when neither source answered (don't show R$ 0,00 as a balance).
      consolidated: asaas == null && bank == null ? null : (asaas ?? 0) + (bank ?? 0),
    },
  });
});
