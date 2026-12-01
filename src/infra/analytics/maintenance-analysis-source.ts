/**
 * Busca os fatos da análise de manutenção no banco e entrega à conta pura
 * (`core/analytics/maintenance-analysis.ts`). Usado pela rota
 * `GET /api/v1/maintenances/analysis`, pelo painel e pela ferramenta da IA —
 * por isso não importa nada de `next/*`.
 */
import { prisma } from "@/infra/db/prisma";
import {
  analyzeMaintenance,
  type AnalysisDimension,
  type AnalysisMaintenance,
  type AnalysisReading,
  type AnalysisRental,
  type AnalysisRevenue,
  type AnalysisVehicle,
  type MaintenanceAnalysis,
  type MaintenancePayer,
} from "@/core/analytics/maintenance-analysis";

/** Locações que de fato rodaram (o veículo saiu com o cliente). */
const RAN = ["ACTIVE", "RETURNED"] as const;
const SETTLED = ["RECEIVED", "CONFIRMED"] as const;

export function payerOf(
  performedByCustomerId: string | null,
  statuses: string[],
): MaintenancePayer {
  if (!performedByCustomerId) return "COMPANY";
  if (statuses.includes("PAID")) return "CUSTOMER_REIMBURSED";
  if (statuses.some((s) => s === "PENDING" || s === "APPROVED")) return "CUSTOMER_PENDING";
  return "CUSTOMER_NOT_REIMBURSED";
}

const minDate = (dates: (Date | null | undefined)[]) =>
  dates.reduce<Date | null>((acc, d) => (d && (!acc || d < acc) ? d : acc), null);
const maxDate = (dates: (Date | null | undefined)[]) =>
  dates.reduce<Date | null>((acc, d) => (d && (!acc || d > acc) ? d : acc), null);

export interface MaintenanceAnalysisQuery {
  dimension: AnalysisDimension | null;
  /** YYYY-MM-DD, as duas pontas incluídas. */
  from: string;
  to: string;
  groupKey?: string | null;
}

export async function loadMaintenanceAnalysis(
  query: MaintenanceAnalysisQuery,
): Promise<MaintenanceAnalysis> {
  const [vehicleRows, rentalRows, maintenanceRows, inspectionRows, paymentRows] =
    await Promise.all([
      prisma.vehicle.findMany({
        select: {
          id: true,
          plate: true,
          year: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          modelId: true,
          model: { select: { name: true, brand: { select: { name: true } } } },
          ownerPartnerId: true,
          ownerPartner: { select: { name: true, tradeName: true } },
        },
      }),
      prisma.rental.findMany({
        where: { status: { in: [...RAN] }, customer: { isTest: false } },
        select: {
          id: true,
          code: true,
          vehicleId: true,
          customerId: true,
          status: true,
          startDate: true,
          endDate: true,
          handoverAt: true,
          terminatedAt: true,
          updatedAt: true,
          customer: { select: { name: true, excludeFromMetrics: true } },
        },
      }),
      prisma.maintenance.findMany({
        where: { OR: [{ rentalId: null }, { rental: { customer: { isTest: false } } }] },
        select: {
          id: true,
          vehicleId: true,
          rentalId: true,
          performedAt: true,
          type: true,
          services: true,
          cost: true,
          mileage: true,
          provider: true,
          description: true,
          performedByCustomerId: true,
          reimbursementRequests: { select: { status: true } },
        },
      }),
      prisma.inspection.findMany({
        where: { mileage: { not: null } },
        select: { vehicleId: true, createdAt: true, mileage: true },
      }),
      prisma.payment.findMany({
        where: {
          rentalId: { not: null },
          purpose: { not: "CAUTION" },
          status: { in: [...SETTLED] },
          paidAt: { not: null },
          rental: { customer: { isTest: false, excludeFromMetrics: false } },
        },
        select: { rentalId: true, paidAt: true, paidValue: true, amount: true },
      }),
    ]);

  const rentals: AnalysisRental[] = rentalRows.map((r) => ({
    id: r.id,
    code: r.code,
    vehicleId: r.vehicleId,
    customerId: r.customerId,
    customerName: r.customer.name,
    from: r.handoverAt ?? r.startDate,
    to: r.terminatedAt ?? (r.status === "RETURNED" ? r.endDate ?? r.updatedAt : null),
  }));

  const maintenances: AnalysisMaintenance[] = maintenanceRows.map((m) => ({
    id: m.id,
    vehicleId: m.vehicleId,
    rentalId: m.rentalId,
    performedAt: m.performedAt,
    type: m.type,
    services: m.services,
    cost: m.cost?.toNumber() ?? null,
    provider: m.provider,
    description: m.description,
    payer: payerOf(m.performedByCustomerId, m.reimbursementRequests.map((r) => r.status)),
  }));

  const readings: AnalysisReading[] = [
    ...maintenanceRows
      .filter((m) => m.mileage != null)
      .map((m) => ({ vehicleId: m.vehicleId, at: m.performedAt, km: m.mileage! })),
    ...inspectionRows.map((i) => ({ vehicleId: i.vehicleId, at: i.createdAt, km: i.mileage! })),
  ];

  const revenues: AnalysisRevenue[] = paymentRows.map((p) => ({
    rentalId: p.rentalId!,
    paidAt: p.paidAt!,
    amount: (p.paidValue ?? p.amount).toNumber(),
  }));

  // Na frota desde o primeiro sinal de vida (cadastro, locação, manutenção ou
  // leitura); a inativa sai no último sinal.
  const byVehicle = <T extends { vehicleId: string }>(list: T[]) => {
    const map = new Map<string, T[]>();
    for (const x of list) map.set(x.vehicleId, [...(map.get(x.vehicleId) ?? []), x]);
    return map;
  };
  const rentalsOf = byVehicle(rentals);
  const maintsOf = byVehicle(maintenances);
  const readingsOf = byVehicle(readings);

  const vehicles: AnalysisVehicle[] = vehicleRows.map((v) => {
    const rs = rentalsOf.get(v.id) ?? [];
    const ms = maintsOf.get(v.id) ?? [];
    const ks = readingsOf.get(v.id) ?? [];
    const activity = [
      ...rs.flatMap((r) => [r.from, r.to]),
      ...ms.map((m) => m.performedAt),
      ...ks.map((k) => k.at),
    ];
    return {
      id: v.id,
      label: `${v.model.brand.name} ${v.model.name}`,
      plate: v.plate,
      modelId: v.modelId,
      year: v.year,
      ownerId: v.ownerPartnerId,
      ownerName: v.ownerPartner ? v.ownerPartner.tradeName || v.ownerPartner.name : null,
      inFleetFrom: minDate([v.createdAt, ...activity]) ?? v.createdAt,
      inFleetTo: v.status === "INACTIVE" ? maxDate(activity) ?? v.updatedAt : null,
    };
  });

  return analyzeMaintenance({
    dimension: query.dimension,
    from: query.from,
    to: query.to,
    vehicles,
    rentals,
    maintenances,
    revenues,
    readings,
    groupKey: query.groupKey ?? null,
  });
}
