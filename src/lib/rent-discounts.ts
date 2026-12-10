import { isRentLike, type Payment } from "@/core/payments/payment.entity";
import { rentChargeDiscounts } from "@/core/rentals/rent-charge-discounts";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";

const CENT = 0.005;

/**
 * Desconto da casa que cobre o que faltou em cada cobrança de aluguel paga a
 * menos (`rentChargeDiscounts`), para quem monta o `amounts` da cobrança.
 * Só carrega a locação quando há cobrança de aluguel paga a menos nela — o
 * caso comum não custa nada. Chave = id da cobrança.
 */
export async function rentDiscountsFor(charges: Payment[]): Promise<Map<string, number>> {
  const rentalIds = new Set(
    charges
      .filter(
        (c) =>
          isRentLike(c.purpose) &&
          c.rentalId &&
          (c.status === "RECEIVED" || c.status === "CONFIRMED") &&
          (c.paidValue ?? c.amount) < c.amount - CENT,
      )
      .map((c) => c.rentalId as string),
  );
  const today = todayCalendarInBrasilia();
  const maps = await Promise.all(
    [...rentalIds].map(async (rentalId) => {
      const [rental, rentalCharges, receipts] = await Promise.all([
        container.rentals.getById(rentalId),
        container.billing.listStoredChargesByRental(rentalId),
        container.rentReceipts.listForRental(rentalId),
      ]);
      return rentChargeDiscounts({
        rental,
        charges: rentalCharges,
        receipts: receipts.receipts,
        today,
      });
    }),
  );
  return new Map(maps.flatMap((m) => [...m]));
}
