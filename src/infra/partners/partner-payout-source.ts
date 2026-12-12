/**
 * Loads the facts of a partner contract's month and hands them to the pure
 * calculation (`core/partners/partner-payout.ts`): the contract's vehicles,
 * the rentals of those vehicles (each one's rent statement, oldest-first —
 * the same days as the customer's statement) and the maintenance with who
 * paid it. Used by `GET /api/v1/partner-contracts/:id/payout` and the AI tool,
 * so it imports nothing from `next/*`.
 */
import { prisma } from "@/infra/db/prisma";
import { PrismaRentalRepository } from "@/infra/repositories/prisma-rental.repository";
import { PrismaPaymentRepository } from "@/infra/repositories/prisma-payment.repository";
import { PrismaRentReceiptRepository } from "@/infra/repositories/prisma-rent-receipt.repository";
import { maintenancePayer, type MaintenancePaidBy } from "@/core/maintenances/maintenance-payer";
import { maintenanceServiceLabel } from "@/lib/labels";
import { payoutRentalFacts } from "@/core/partners/partner-payout-rental";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import type { PartnerContract } from "@/core/partners/partner.entity";
import { REAL_CUSTOMER } from "@/infra/db/metrics-scope";
import { payoutExpenses } from "./partner-expense-source";
import {
  partnerPayoutStatement,
  type PartnerPayoutStatement,
  type PayoutInput,
  type PayoutMaintenance,
  type PayoutRental,
  type PayoutVehicle,
} from "@/core/partners/partner-payout";

/** Rentals that never ran (draft, before the handover is irrelevant: the statement starts it). */
const SKIPPED = ["DRAFT", "CANCELLED", "WITHDRAWN"] as const;

export async function loadPartnerPayout(
  contract: PartnerContract,
  year: number,
  month: number,
): Promise<PartnerPayoutStatement> {
  return partnerPayoutStatement({ ...(await loadPayoutFacts(contract)), year, month });
}

/** The facts of the contract (vehicles, rentals' days, maintenance) — every month. */
export async function loadPayoutFacts(contract: PartnerContract): Promise<Omit<PayoutInput, "year" | "month">> {
  const vehicleIds = contract.vehicles.map((v) => v.vehicleId);
  const rentalRepo = new PrismaRentalRepository(prisma);
  const paymentRepo = new PrismaPaymentRepository(prisma);
  const receiptRepo = new PrismaRentReceiptRepository(prisma);
  const today = todayCalendarInBrasilia();

  const [vehicleRows, rentalRows, maintenanceRows] = await Promise.all([
    prisma.vehicle.findMany({
      where: { id: { in: vehicleIds } },
      select: { id: true, plate: true, year: true, model: { select: { name: true, brand: { select: { name: true } } } } },
    }),
    prisma.rental.findMany({
      // Real money, not a metric: a customer out of the indicators
      // (`excludeFromMetrics`) still paid real rent, which is the partner's
      // revenue. Only test customers stay out (see counts-in-metrics.ts).
      where: { vehicleId: { in: vehicleIds }, status: { notIn: [...SKIPPED] }, customer: REAL_CUSTOMER },
      select: { id: true },
    }),
    prisma.maintenance.findMany({
      where: { vehicleId: { in: vehicleIds } },
      select: {
        id: true,
        vehicleId: true,
        performedAt: true,
        cost: true,
        description: true,
        services: true,
        paidBy: true,
        reimbursementRequests: { select: { status: true } },
      },
    }),
  ]);

  const byId = new Map(vehicleRows.map((v) => [v.id, v]));
  const vehicles: PayoutVehicle[] = contract.vehicles.map((link) => {
    const v = byId.get(link.vehicleId);
    return {
      vehicleId: link.vehicleId,
      label: v ? `${v.model.brand.name} ${v.model.name} ${v.year}` : "Veículo",
      plate: v?.plate ?? "",
      joinedAt: link.joinedAt,
      leftAt: link.leftAt,
    };
  });

  const rentals: PayoutRental[] = [];
  for (const { id } of rentalRows) {
    const rental = await rentalRepo.findById(id);
    if (!rental) continue;
    const [charges, receipts] = await Promise.all([paymentRepo.listByRental(id), receiptRepo.listByRental(id)]);
    const line = payoutRentalFacts({ rental, charges, receipts, today });
    if (line) rentals.push(line);
  }

  const maintenances: PayoutMaintenance[] = maintenanceRows.map((m) => ({
    id: m.id,
    vehicleId: m.vehicleId,
    performedAt: m.performedAt,
    cost: m.cost?.toNumber() ?? null,
    payer: maintenancePayer(m.paidBy as MaintenancePaidBy, m.reimbursementRequests.map((r) => r.status)),
    description: m.description ?? (m.services.length ? m.services.map(maintenanceServiceLabel).join(", ") : null),
  }));

  const expenses = await payoutExpenses(contract.id);
  return { terms: contract, vehicles, rentals, maintenances, today, expenses };
}

