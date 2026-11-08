import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { prisma } from "@/infra/db/prisma";
import { actorName } from "@/app/api/v1/actor";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { debtPlanDto, toDebtListDto } from "./debt-dto";

/**
 * The debt as GET /debts/:id shows it — also the body of every debt write, so
 * the SPA updates its cache without a refetch.
 */
export async function debtDetailDto(id: string) {
  const today = todayCalendarInBrasilia();
  const debt = await container.debts.getById(id); // 404 if missing

  const payerIds = [...new Set(debt.payments.map((p) => p.createdByUserId).filter((v): v is string => !!v))];
  const [docs, paymentDocs, vehicle, createdByName, payers] = await Promise.all([
    container.documents.listByOwner("DEBT", id),
    container.documents.listByOwnerIds("DEBT_PAYMENT", debt.payments.map((p) => p.id)),
    debt.vehicleId ? container.vehicles.getById(debt.vehicleId).catch(() => null) : null,
    actorName({ userId: debt.createdByUserId, customerId: null }),
    payerIds.length
      ? prisma.user.findMany({ where: { id: { in: payerIds } }, select: { id: true, name: true } })
      : [],
  ]);
  const payerName = new Map(payers.map((u) => [u.id, u.name]));

  return {
    ...toDebtListDto(debt, today),
    notes: debt.notes,
    createdByName,
    vehicle: vehicle
      ? {
          id: vehicle.id,
          plate: vehicle.plate,
          label: `${vehicle.brand.name} ${vehicle.model.name}`,
        }
      : null,
    plan: debtPlanDto(debt, today),
    payments: debt.payments.map((p) => ({
      id: p.id,
      amount: p.amount,
      surcharge: p.surcharge,
      discount: p.discount,
      barcode: p.barcode,
      paidAt: p.paidAt,
      notes: p.notes,
      /** Who launched it (staff). */
      createdByName: p.createdByUserId ? (payerName.get(p.createdByUserId) ?? null) : null,
      createdAt: p.createdAt,
      documents: paymentDocs.filter((d) => d.ownerId === p.id).map(toDocumentDto),
    })),
    documents: docs.map(toDocumentDto),
  };
}
