/**
 * Who paid a maintenance — the ONE place that turns `Maintenance.paidBy` (a
 * stored fact since 09/12/2026) plus the state of the linked reimbursement
 * requests into the payer the analysis, the partner payout and the
 * maintenance requests show. Before, "who paid" was guessed from "who
 * registered" with three slightly different rules.
 */

export const MAINTENANCE_PAID_BY = ["COMPANY", "CUSTOMER", "CUSTOMER_REIMBURSABLE"] as const;
export type MaintenancePaidBy = (typeof MAINTENANCE_PAID_BY)[number];

export const MAINTENANCE_PAID_BY_LABELS: Record<MaintenancePaidBy, string> = {
  COMPANY: "Empresa",
  CUSTOMER: "Cliente (sem reembolso)",
  CUSTOMER_REIMBURSABLE: "Cliente (com reembolso)",
};

/** The payer with the reimbursement state folded in (analysis / payout). */
export type MaintenancePayer =
  | "COMPANY"
  | "CUSTOMER_REIMBURSED"
  | "CUSTOMER_PENDING"
  | "CUSTOMER_NOT_REIMBURSED";

/** The customer put the money in (reimbursed later or not). */
export const paidByCustomer = (paidBy: MaintenancePaidBy): boolean => paidBy !== "COMPANY";

/**
 * `reimbursementStatuses`: the statuses of the reimbursement requests linked
 * to the maintenance (any order). A PAID one wins; PENDING/APPROVED = in
 * progress; anything else (none, REJECTED, FAILED) = not reimbursed.
 */
export function maintenancePayer(
  paidBy: MaintenancePaidBy,
  reimbursementStatuses: readonly string[],
): MaintenancePayer {
  if (!paidByCustomer(paidBy)) return "COMPANY";
  if (reimbursementStatuses.includes("PAID")) return "CUSTOMER_REIMBURSED";
  if (reimbursementStatuses.some((s) => s === "PENDING" || s === "APPROVED")) return "CUSTOMER_PENDING";
  return "CUSTOMER_NOT_REIMBURSED";
}

/**
 * Default for a maintenance the CUSTOMER registers (portal, WhatsApp): on a
 * rental where the customer takes care of oil (CUSTOMER_OIL) there is no
 * reimbursement; otherwise he may ask for one.
 */
export function customerRegisteredPaidBy(maintenanceRule: string | null | undefined): MaintenancePaidBy {
  return maintenanceRule === "CUSTOMER_OIL" ? "CUSTOMER" : "CUSTOMER_REIMBURSABLE";
}
