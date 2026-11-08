import { NextResponse } from "next/server";
import { REIMBURSEMENT_MISSING_ITEMS } from "@/core/reimbursements/reimbursement.entity";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/reimbursements → staff queue: `pending` (Aguardando análise) and
 * `history`, newest first. Each request carries the validated pix destination,
 * the maintenance it came from and the receipts the staff checks before paying
 * (its own attachments + the maintenance's). Approving (pix out) does not
 * exist in v1 — money never leaves through the system; reject is
 * POST /:id/reject and "paid outside" is POST /:id/paid.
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

  const toDto = (r: (typeof all)[number]) => {
    const m = r.maintenanceId ? maintenanceById.get(r.maintenanceId) : undefined;
    return {
      id: r.id,
      status: r.status,
      amount: r.amount,
      reason: r.reason,
      staffNote: r.staffNote,
      customer: { id: r.customerId, name: r.customerName ?? null },
      rental: r.rentalId ? { id: r.rentalId, code: r.rentalCode ?? null } : null,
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
            documents: maintenanceDocs.filter((d) => d.ownerId === m.id).map(toDocumentDto),
          }
        : null,
      documents: requestDocs.filter((d) => d.ownerId === r.id).map(toDocumentDto),
      transferId: r.transferId,
      paidAt: r.paidAt,
      paidAmount: r.paidAmount,
      paidNote: r.paidNote,
      reviewedAt: r.reviewedAt,
      createdAt: r.createdAt,
    };
  };

  return NextResponse.json({
    pending: all.filter((r) => r.status === "PENDING").map(toDto),
    history: all.filter((r) => r.status !== "PENDING").map(toDto),
    /** The rejection checklist ({code, label}) — what POST /:id/reject takes. */
    missingItems: REIMBURSEMENT_MISSING_ITEMS,
  });
});
