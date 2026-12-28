import { NextResponse } from "next/server";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { ConflictError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { readMileage } from "@/lib/maintenance-requests/link";
import { attachMaintenanceOdometer, odometerPhotoError } from "@/lib/maintenances/odometer";
import { fileFrom } from "@/app/api/v1/documents/document-write";
import { attachPurchaseProof } from "@/lib/purchase-proof";
import { filesOf, ownOpenRental, readForm, toUpload } from "../../../me-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/rentals/:id/oil-changes — multipart: `mileage?` (km do painel)
 * + `odometerPhoto?`, `performedAt?` (YYYY-MM-DD, default
 * today, not in the future), `receipt` (invoice or receipt) and `paymentProof`,
 * both repeatable. Nothing is required (the team's call, 28/12/2026).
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
  const typed = readMileage(form.get("mileage"));
  const mileage = Number.isNaN(typed) ? null : typed;
  const photo = fileFrom(form.get("odometerPhoto"));
  const performedAtRaw = String(form.get("performedAt") ?? "").trim();
  const performedAt = performedAtRaw ? new Date(`${performedAtRaw.slice(0, 10)}T00:00:00Z`) : todayCalendarInBrasilia();

  const fields: Record<string, string> = {};
  if (mileage !== null && (mileage <= 0 || mileage > 9_999_999)) {
    fields.mileage = "Confira o km do painel";
  }
  const photoError = photo && odometerPhotoError(photo);
  if (photoError) fields.odometerPhoto = photoError;
  if (Number.isNaN(performedAt.getTime()) || performedAt.getTime() > todayCalendarInBrasilia().getTime()) {
    fields.performedAt = "Informe o dia da troca (hoje ou antes)";
  }
  const receipts = filesOf(form, "receipt");
  const paymentProofs = filesOf(form, "paymentProof");
  if (Object.keys(fields).length) throw new ValidationError("Dados inválidos", fields);

  const maintenance = await container.maintenances.createCustomerOilChange({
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
  if (photo) await attachMaintenanceOdometer(maintenance.id, await toUpload(photo), customer.id);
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
    // A file he sent could not be stored: undo it, so he tries again whole.
    await container.maintenances.delete(maintenance.id).catch(() => undefined);
    throw error;
  }
  return NextResponse.json({ id: maintenance.id }, { status: 201 });
});
