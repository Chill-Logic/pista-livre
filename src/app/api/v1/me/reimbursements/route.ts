import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/me/reimbursements → all of the customer's requests, the ones that
 * ask for action (REJECTED / PENDING) first, then newest first — the portal
 * home's order.
 */
export const GET = apiRoute(async (req) => {
  const customer = await requireBearerCustomer(req);
  const [requests, rentals] = await Promise.all([
    container.reimbursements.listByCustomer(customer.id),
    container.rentals.listByCustomer(customer.id),
  ]);
  const docs = await container.documents.listByOwnerIds(
    "REIMBURSEMENT",
    requests.map((r) => r.id),
  );
  const codeById = new Map(rentals.map((r) => [r.id, r.code]));
  const actionable = (s: string) => s === "REJECTED" || s === "PENDING";
  const sorted = [...requests].sort((a, b) => {
    if (actionable(a.status) !== actionable(b.status)) {
      return actionable(a.status) ? -1 : 1;
    }
    return b.createdAt.getTime() - a.createdAt.getTime();
  });

  return NextResponse.json({
    items: sorted.map((r) => ({
      id: r.id,
      amount: r.amount,
      reason: r.reason,
      status: r.status,
      staffNote: r.staffNote,
      pixOwnerName: r.pixOwnerName,
      maintenanceId: r.maintenanceId,
      rental: r.rentalId
        ? { id: r.rentalId, code: codeById.get(r.rentalId) ?? null }
        : null,
      createdAt: r.createdAt,
      reviewedAt: r.reviewedAt,
      documents: docs.filter((d) => d.ownerId === r.id).map(toDocumentDto),
    })),
  });
});
