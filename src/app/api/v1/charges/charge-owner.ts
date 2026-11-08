import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import type { Body } from "./charge-write";

/**
 * `customerId` (required) + `rentalId?` of a standalone write, checked: the
 * customer exists and the rental, if any, is HIS (else 422 on the field).
 */
export async function customerAndRental(body: Body) {
  const customerId = String(body.customerId ?? "").trim();
  if (!customerId) {
    throw new ValidationError("Selecione um cliente", { customerId: "Selecione um cliente" });
  }
  await container.customers.getById(customerId).catch(() => {
    throw new ValidationError("Dados inválidos", { customerId: "Cliente não encontrado" });
  });
  const rentalId = String(body.rentalId ?? "").trim() || null;
  if (!rentalId) return { customerId, rental: null };
  const rental = await container.rentals.getById(rentalId).catch(() => null);
  if (!rental || rental.customer.id !== customerId) {
    throw new ValidationError("Dados inválidos", { rentalId: "Locação não é deste cliente" });
  }
  return { customerId, rental };
}
