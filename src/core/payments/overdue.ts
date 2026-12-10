/**
 * "Está atrasada?" — one rule for the whole system. Overdue = still open and
 * the due date (a calendar date, midnight UTC) is BEFORE today, where "today"
 * is Brasília's calendar day (`todayCalendarInBrasilia`), never the server
 * clock: the due day itself is still on time. The provider's OVERDUE status
 * counts as overdue too (it only flips a bit later, never earlier).
 */
export function isPaymentOverdue(
  payment: { status: string; dueDate: Date | string | null },
  /** Brasília's calendar day at midnight UTC (`todayCalendarInBrasilia()`). */
  today: Date,
): boolean {
  if (payment.status === "OVERDUE") return true;
  if (payment.status !== "PENDING" || !payment.dueDate) return false;
  const due = new Date(payment.dueDate);
  const dueDay = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  return dueDay < today.getTime();
}

/** The status an OPEN charge should have on `today`: OVERDUE once its due date passed. */
export function openStatusOn(dueDate: Date | string | null, today: Date): "PENDING" | "OVERDUE" {
  return isPaymentOverdue({ status: "PENDING", dueDate }, today) ? "OVERDUE" : "PENDING";
}
