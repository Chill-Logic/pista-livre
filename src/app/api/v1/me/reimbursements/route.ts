import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { allowsReimbursement, NO_REIMBURSEMENT_MESSAGE } from "@/core/rentals/rental.entity";
import { toDocumentDto } from "@/app/api/v1/document-dto";
import { ConflictError, NotFoundError, ValidationError } from "@/core/shared/errors";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { fileFrom } from "@/app/api/v1/documents/document-write";
import { readMileage } from "@/lib/maintenance-requests/link";
import { odometerPhotoError } from "@/lib/maintenances/odometer";
import { attachPurchaseProof } from "@/lib/purchase-proof";
import { filesOf, ownOpenRental, readForm, toUpload } from "../me-write";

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
      mileage: r.mileage,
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
 * POST /api/v1/me/reimbursements — multipart: rentalId, walletMethodId, reason,
 * amount?, maintenanceId?, and, all optional since 29/12/2026: mileage (km do
 * painel), odometerPhoto (filed under "Painel/Hodômetro"), `receipt` (invoice
 * or receipt) and `paymentProof`, both repeatable → 201 {id, status, amount}.
 * If a file sent can't be stored, the request is undone. Same rules as the portal: the
 * destination is re-derived from the customer's wallet (validated key, never a
 * typed one), and a maintenance-based refund is LOCKED to its cost (`amount`
 * ignored). One live request per maintenance (else 422). Closed rental → 409.
 * More files: POST /me/reimbursements/:id/documents, one file per request.
 * No money moves — the staff pays outside and marks it paid.
 */
export const POST = apiRoute(async (req) => {
  const customer = await requireBearerCustomer(req);
  const form = await readForm(req);
  const body = Object.fromEntries(
    [...form.entries()].filter(([, v]) => typeof v === "string"),
  ) as Record<string, unknown>;
  const photo = fileFrom(form.get("odometerPhoto"));
  const mileage = readMileage(body.mileage);
  const fields: Record<string, string> = {};
  if (mileage !== null && (mileage <= 0 || mileage > 9_999_999)) fields.mileage = "Confira o km do painel";
  const photoError = odometerPhotoError(photo);
  if (photoError) fields.odometerPhoto = photoError;
  const rentalId = String(body.rentalId ?? "");
  const maintenanceId = String(body.maintenanceId ?? "") || null;
  const receipts = filesOf(form, "receipt");
  const paymentProofs = filesOf(form, "paymentProof");
  if (Object.keys(fields).length) throw new ValidationError("Dados inválidos", fields);
  const walletMethodId = String(body.walletMethodId ?? "");
  const rental = await ownOpenRental(rentalId, customer.id);
  if (!allowsReimbursement(rental)) {
    // CUSTOMER_OIL without "Pode pedir reembolso": he pays the upkeep.
    throw new ConflictError(NO_REIMBURSEMENT_MESSAGE);
  }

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
    mileage,
    reason: String(body.reason ?? ""),
    pixKey: method.pixKey,
    pixKeyType: method.pixKeyType,
  });
  const categories = await container.documentCategories.listForOwner("REIMBURSEMENT");
  const category =
    categories.find((c) => c.slug === "painel-hodometro") ?? categories.find((c) => c.slug === "foto");
  try {
    if (photo) {
      await container.documents.attach({
        ownerType: "REIMBURSEMENT",
        ownerId: r.id,
        categoryId: category?.id,
        ...(await toUpload(photo)),
        uploadedByCustomerId: customer.id,
      });
    }
    await attachPurchaseProof(
      { type: "REIMBURSEMENT", id: r.id },
      {
        receipts: await Promise.all(receipts.map(toUpload)),
        paymentProofs: await Promise.all(paymentProofs.map(toUpload)),
      },
      customer.id,
    );
  } catch (error) {
    // A file he sent could not be stored: undo it, so he tries again whole.
    await container.reimbursements.deleteRequest(r.id).catch(() => undefined);
    throw error;
  }
  return NextResponse.json({ id: r.id, status: r.status, amount: r.amount }, { status: 201 });
});
