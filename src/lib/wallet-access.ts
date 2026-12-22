import { ForbiddenError } from "@/core/shared/errors";
import { container } from "@/infra/container";

/**
 * Pix keys are for refunds, which only exist during a rental. Adding one
 * checks it in the central bank (owner's name, bank, masked CPF): open to
 * anyone, it is a free "who owns this phone/CPF?" lookup — the fake sign-ups
 * of 2026-12-22 logged in to the portal with exactly that within reach. So
 * the CUSTOMER may only add/check a key with a rental in progress (ACTIVE);
 * the team (backfill) is not limited by this.
 */
export async function assertCustomerMayUsePix(customerId: string): Promise<void> {
  const rentals = await container.rentals.listByCustomer(customerId);
  if (!rentals.some((r) => r.status === "ACTIVE")) {
    throw new ForbiddenError(
      "A carteira pix abre quando a sua locação estiver em andamento (é para onde vão os reembolsos).",
    );
  }
}
