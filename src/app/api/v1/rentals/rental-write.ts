import { ValidationError } from "@/core/shared/errors";
import { prisma } from "@/infra/db/prisma";

const BASE_FIELDS = [
  "customerId",
  "vehicleId",
  "startDate",
  "endDate",
  "rate",
  "ratePeriod",
  "paymentMethod",
  "paymentWeekday",
  "cautionType",
  "cautionTotal",
  "cautionInstallmentValue",
  "cautionWeekday",
  "cautionInstallments",
  "rentBillingTiming",
  "notes",
] as const;

/**
 * Only the fields the gestão form edits — `autoBillingEnabled`, billing channel,
 * skip/waived days and rate segments have their own flows (they change what
 * the customer owes) and are NOT writable through create/edit.
 */
export function pickRentalBody(
  body: Record<string, unknown>,
  extra: readonly string[] = [],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of [...BASE_FIELDS, ...extra]) {
    if (key in body) out[key] = body[key];
  }
  return out;
}

/**
 * A missing customer/vehicle would surface as a FK error (500); answer it as
 * the field it is.
 */
export async function assertRentalRefs(body: Record<string, unknown>): Promise<void> {
  const fields: Record<string, string> = {};
  const customerId = typeof body.customerId === "string" ? body.customerId : "";
  const vehicleId = typeof body.vehicleId === "string" ? body.vehicleId : "";
  const [customer, vehicle] = await Promise.all([
    customerId
      ? prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } })
      : null,
    vehicleId
      ? prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } })
      : null,
  ]);
  if (customerId && !customer) fields.customerId = "Cliente não encontrado";
  if (vehicleId && !vehicle) fields.vehicleId = "Veículo não encontrado";
  if (Object.keys(fields).length) throw new ValidationError("Dados inválidos", fields);
}
