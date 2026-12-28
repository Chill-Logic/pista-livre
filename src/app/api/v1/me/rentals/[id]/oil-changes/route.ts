import { NextResponse } from "next/server";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { ConflictError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { readMileage } from "@/lib/maintenance-requests/link";
import { attachMaintenanceOdometer, odometerPhotoError } from "@/lib/maintenances/odometer";
import { fileFrom } from "@/app/api/v1/documents/document-write";
import { attachPurchaseProof, purchaseProofErrors } from "@/lib/purchase-proof";
import { filesOf, ownOpenRental, readForm, toUpload } from "../../../me-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/rentals/:id/oil-changes — multipart: `mileage` (km do painel)
 * + `odometerPhoto` (REQUIRED, both), `performedAt?` (YYYY-MM-DD, default
 * today, not in the future), `receipt` (invoice or receipt) and `paymentProof` —
 * both REQUIRED since 28/12/2026, repeatable.
 * Only on a rental with the rule CUSTOMER_OIL (he pays the oil): it becomes a
 * PREVENTIVE maintenance with the fluids service, done by him, at no cost to
 * the company → 201 {id}. Other rule → 409. Closed rental → 409.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const customer = await requireBearerCustomer(req);
  const { id } = await params;
  const rental = await ownOpenRental(id, customer.id);
  if (rental.maintenanceRule !== "CUSTOMER_OIL") {
    throw new ConflictError("Nesta locação a troca de óleo é feita pela equipe");
  }
  const form = await readForm(req);
  const mileage = readMileage(form.get("mileage"));
  const photo = fileFrom(form.get("odometerPhoto"));
  const performedAtRaw = String(form.get("performedAt") ?? "").trim();
  const performedAt = performedAtRaw ? new Date(`${performedAtRaw.slice(0, 10)}T00:00:00Z`) : todayCalendarInBrasilia();

  const fields: Record<string, string> = {};
  if (!Number.isInteger(mileage) || mileage <= 0 || mileage > 9_999_999) {
    fields.mileage = "Informe o km que está no painel";
  }
  const photoError = odometerPhotoError(photo);
  if (photoError) fields.odometerPhoto = photoError;
  if (Number.isNaN(performedAt.getTime()) || performedAt.getTime() > todayCalendarInBrasilia().getTime()) {
    fields.performedAt = "Informe o dia da troca (hoje ou antes)";
  }
  const receipts = filesOf(form, "receipt");
  const paymentProofs = filesOf(form, "paymentProof");
  Object.assign(fields, purchaseProofErrors({ receipts: receipts.length, paymentProofs: paymentProofs.length }));
  if (Object.keys(fields).length) throw new ValidationError("Dados inválidos", fields);

  const maintenance = await container.maintenances.create({
    vehicleId: rental.vehicle.id,
    rentalId: id,
    type: "PREVENTIVE",
    performedAt,
    services: ["FLUIDS"],
    mileage,
    cost: null,
    description: "Troca de óleo (registrada pelo cliente)",
    performedByCustomerId: customer.id,
    // CUSTOMER_OIL rule: the customer pays the oil, no reimbursement.
    paidBy: "CUSTOMER",
  });
  await attachMaintenanceOdometer(
    maintenance.id,
    { filename: photo!.name, contentType: photo!.type, body: Buffer.from(await photo!.arrayBuffer()) },
    customer.id,
  );
  try {
    await attachPurchaseProof(
      { type: "MAINTENANCE", id: maintenance.id },
      {
        receipts: await Promise.all(receipts.map(toUpload)),
        paymentProofs: await Promise.all(paymentProofs.map(toUpload)),
      },
      customer.id,
    );
  } catch (error) {
    // Without its proof the oil change doesn't stand: undo it.
    await container.maintenances.delete(maintenance.id).catch(() => undefined);
    throw error;
  }
  return NextResponse.json({ id: maintenance.id }, { status: 201 });
});
