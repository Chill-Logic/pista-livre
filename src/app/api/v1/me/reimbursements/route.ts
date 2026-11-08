import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { NotFoundError, ValidationError } from "@/core/shared/errors";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { ownOpenRental } from "../me-write";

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
      paidAt: r.paidAt,
      paidAmount: r.paidAmount,
      paidNote: r.paidNote,
      documents: docs.filter((d) => d.ownerId === r.id).map(toDocumentDto),
    })),
  });
});

/**
 * POST /api/v1/me/reimbursements {rentalId, walletMethodId, reason, amount?,
 * maintenanceId?} → 201 {id, status, amount}. Same rules as the portal: the
 * destination is re-derived from the customer's wallet (validated key, never a
 * typed one), and a maintenance-based refund is LOCKED to its cost (`amount`
 * ignored). One live request per maintenance (else 422). Closed rental → 409.
 * Receipts: POST /me/reimbursements/:id/documents, one file per request.
 * No money moves — the staff pays outside and marks it paid.
 */
export const POST = apiRoute(async (req) => {
  const customer = await requireBearerCustomer(req);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const rentalId = String(body.rentalId ?? "");
  const maintenanceId = String(body.maintenanceId ?? "") || null;
  const walletMethodId = String(body.walletMethodId ?? "");
  await ownOpenRental(rentalId, customer.id);

  if (!walletMethodId) {
    const message = "Escolha uma chave pix cadastrada na carteira";
    throw new ValidationError(message, { walletMethodId: message });
  }
  const method = await container.wallet.getOwned(walletMethodId, customer.id).catch(() => {
    throw new ValidationError("Dados inválidos", { walletMethodId: "Chave não encontrada" });
  });
  if (method.type !== "PIX" || !method.pixKey || !method.pixKeyType) {
    throw new ValidationError("Método de pagamento inválido", {
      walletMethodId: "Método de pagamento inválido",
    });
  }

  let amount = Number(body.amount ?? 0);
  if (maintenanceId) {
    const m = await container.maintenances.getById(maintenanceId).catch(() => null);
    if (!m || m.rentalId !== rentalId || m.performedByCustomerId !== customer.id) {
      throw new NotFoundError("Maintenance", maintenanceId);
    }
    if (!m.cost || m.cost <= 0) {
      throw new ValidationError("Manutenção sem valor para reembolso");
    }
    amount = m.cost;
  }

  const r = await container.reimbursements.request({
    customerId: customer.id,
    rentalId,
    maintenanceId,
    walletMethodId: method.id,
    pixOwnerName: method.ownerName,
    amount,
    reason: String(body.reason ?? ""),
    pixKey: method.pixKey,
    pixKeyType: method.pixKeyType,
  });
  return NextResponse.json({ id: r.id, status: r.status, amount: r.amount }, { status: 201 });
});
