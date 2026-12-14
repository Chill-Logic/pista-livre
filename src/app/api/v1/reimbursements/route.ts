import { NextResponse } from "next/server";
import {
  isAwaitingPayment,
  REIMBURSEMENT_MISSING_ITEMS,
} from "@/core/reimbursements/reimbursement.entity";
import { prisma } from "@/infra/db/prisma";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/reimbursements → staff queue: `pending` (Aguardando análise),
 * `toPay` (approved, waiting for the pix sent by hand) and `history`, newest
 * first. Each request carries the pix destination, the vehicle (its rental's),
 * the linked maintenance (or why it isn't one) and the receipts. Approving moves
 * no money: POST /:id/approve (link required), then POST /:id/paid; reject is
 * POST /:id/reject.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  // Same as the gestão page: settle requests still processing from the
  // provider's readback (no webhook dependency). Best-effort.
  await container.reimbursements.reconcilePending().catch(() => undefined);
  const all = await container.reimbursements.listAll();

  const maintenanceIds = [
    ...new Set(all.map((r) => r.maintenanceId).filter((v): v is string => Boolean(v))),
  ];
  const [requestDocs, maintenanceDocs, maintenances] = await Promise.all([
    container.documents.listByOwnerIds("REIMBURSEMENT", all.map((r) => r.id)),
    container.documents.listByOwnerIds("MAINTENANCE", maintenanceIds),
    container.maintenances.byIds(maintenanceIds),
  ]);
  const maintenanceById = new Map(maintenances.map((m) => [m.id, m]));
  const rentalIds = [...new Set(all.map((r) => r.rentalId).filter((v): v is string => Boolean(v)))];
  const approverIds = [...new Set(all.map((r) => r.approvedByUserId).filter((v): v is string => Boolean(v)))];
  const [rentals, approvers] = await Promise.all([
    prisma.rental.findMany({
      where: { id: { in: rentalIds } },
      select: { id: true, vehicle: { select: { id: true, plate: true } } },
    }),
    prisma.user.findMany({ where: { id: { in: approverIds } }, select: { id: true, name: true } }),
  ]);
  const vehicleByRental = new Map(rentals.map((r) => [r.id, r.vehicle]));
  const approverName = new Map(approvers.map((u) => [u.id, u.name]));

  const toDto = (r: (typeof all)[number]) => {
    const m = r.maintenanceId ? maintenanceById.get(r.maintenanceId) : undefined;
    const ownDocs = requestDocs.filter((d) => d.ownerId === r.id);
    return {
      id: r.id,
      status: r.status,
      amount: r.amount,
      reason: r.reason,
      /** Km do painel informado no pedido (null = pedido de antes da regra). */
      mileage: r.mileage,
      staffNote: r.staffNote,
      customer: { id: r.customerId, name: r.customerName ?? null },
      rental: r.rentalId ? { id: r.rentalId, code: r.rentalCode ?? null } : null,
      vehicle: r.rentalId ? (vehicleByRental.get(r.rentalId) ?? null) : null,
      destination: {
        pixKey: r.pixKey,
        pixKeyType: r.pixKeyType,
        ownerName: r.pixOwnerName,
        /** Came from a DICT-validated wallet key. */
        validated: r.walletMethodId != null,
      },
      maintenance: m
        ? {
            id: m.id,
            type: m.type,
            performedAt: m.performedAt,
            cost: m.cost,
            description: m.description,
            services: m.services,
            provider: m.provider,
            mileage: m.mileage,
            // A maintenance born from the request holds COPIES of its files:
            // list each file once (same name and size = the same file).
            documents: maintenanceDocs
              .filter((d) => d.ownerId === m.id)
              .filter((d) => !ownDocs.some((o) => o.filename === d.filename && o.size === d.size))
              .map(toDocumentDto),
          }
        : null,
      documents: ownDocs.map(toDocumentDto),
      transferId: r.transferId,
      approvedAt: r.approvedAt,
      approvedByName: r.approvedByUserId ? (approverName.get(r.approvedByUserId) ?? null) : null,
      notMaintenanceReason: r.notMaintenanceReason,
      paidAt: r.paidAt,
      paidAmount: r.paidAmount,
      paidNote: r.paidNote,
      notifiedAt: r.notifiedAt,
      reviewedAt: r.reviewedAt,
      createdAt: r.createdAt,
    };
  };

  return NextResponse.json({
    pending: all.filter((r) => r.status === "PENDING").map(toDto),
    toPay: all.filter(isAwaitingPayment).map(toDto),
    history: all.filter((r) => r.status !== "PENDING" && !isAwaitingPayment(r)).map(toDto),
    /** The rejection checklist ({code, label}) — what POST /:id/reject takes. */
    missingItems: REIMBURSEMENT_MISSING_ITEMS,
  });
});
