import type { Prisma } from "@prisma/client";
import {
  type CalendarDate,
  OPEN_PAYMENT_STATUSES,
  calendarDateToStored,
  todayOf,
} from "@/core/payments/overdue";

/** Database filter for `isPaymentOpen`: still waiting for money. */
export function openPaymentWhere(): Prisma.PaymentWhereInput {
  return { status: { in: [...OPEN_PAYMENT_STATUSES] } };
}

/**
 * Database filter for `isPaymentOverdue` (the same rule): OVERDUE, or PENDING
 * with the due day before today in Brasília.
 */
export function overduePaymentWhere(today: CalendarDate | Date): Prisma.PaymentWhereInput {
  const day = calendarDateToStored(todayOf(today));
  return { OR: [{ status: "OVERDUE" }, { status: "PENDING", dueDate: { lt: day } }] };
}
