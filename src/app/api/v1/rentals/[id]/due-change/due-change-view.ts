import { isRentLike, paymentAmounts } from "@/core/payments/payment.entity";
import { calendarDateOf, isChargeOverdue } from "@/core/payments/overdue";
import { dueChangePlan, type DueChangeInput } from "@/core/rentals/due-change";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";

/**
 * The plan of a due change plus what it leaves alone: open rent charges
 * already past due keep running (late fee and interest) — the dialog says so.
 */
export async function dueChangeView(rentalId: string, input: DueChangeInput) {
  const rental = await container.rentals.getById(rentalId); // 404
  const [last, charges] = await Promise.all([
    container.billing.latestRentCharge(rentalId),
    container.billing.listChargesByRental(rentalId),
  ]);
  const today = todayCalendarInBrasilia();
  const plan = dueChangePlan(rental, last, today, input);
  const overdue = charges
    .filter(
      (c) =>
        isRentLike(c.purpose) &&
        isChargeOverdue(c, calendarDateOf(today)),
    )
    .map((c) => {
      // Late fee and interest until today: the same numbers as the charge list.
      const amounts = paymentAmounts(c);
      return {
        id: c.id,
        dueDate: c.dueDate,
        amount: c.amount,
        surcharge: amounts.surcharge,
        total: amounts.amount,
      };
    });
  return {
    rental,
    plan,
    /** Nenhuma cobrança de aluguel antes da troca. */
    noRentCharge: !last,
    overdue,
    autoBilling: rental.autoBillingEnabled && rental.status === "ACTIVE",
  };
}
