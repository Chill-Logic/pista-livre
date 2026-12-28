import { NotFoundError } from "@/core/shared/errors";
import type { Document } from "@/core/documents/document.entity";
import { allowsReimbursement, type Rental } from "@/core/rentals/rental.entity";
import { container } from "@/infra/container";
import type { ChargeRowView } from "@/lib/charge-view";
import { toRentalListDto } from "@/app/api/v1/rentals/rental-dto";
import { billingDayLabel } from "@/lib/labels";

/**
 * The customer's own rental, or 404 — "not yours" answers exactly like "doesn't
 * exist", so ids can't be probed.
 */
export async function ownRental(rentalId: string, customerId: string) {
  let rental: Rental;
  try {
    rental = await container.rentals.getById(rentalId);
  } catch {
    throw new NotFoundError("Rental", rentalId);
  }
  if (rental.customer.id !== customerId) throw new NotFoundError("Rental", rentalId);
  return rental;
}

/**
 * Portal view of a rental: what /area-cliente/locacoes/[id] shows — no
 * `source`/`notes` (internal), no billing internals.
 */
export function toPortalRentalDto(r: Rental) {
  return {
    ...toRentalListDto(r),
    /** Rescinded: only the day — why (e.g. inadimplência) is never shown to the customer. */
    termination: r.termination ? { date: r.termination.date } : null,
    paymentMethod: r.paymentMethod,
    paymentWeekday: r.paymentWeekday,
    /** CUSTOMER_OIL = he registers his oil changes (the home shows the banner). */
    maintenanceRule: r.maintenanceRule,
    /** false = the home and the rental page have no "Pedir reembolso". */
    allowsReimbursement: allowsReimbursement(r),
    caution: r.cautionType
      ? {
          type: r.cautionType,
          total: r.cautionTotal,
          installmentValue: r.cautionInstallmentValue,
          weekday: r.cautionWeekday,
          installments: r.cautionInstallments,
        }
      : null,
  };
}

/** A charge row as the portal shows it (read-only; pix to pay when open). */
export function toPortalChargeDto(
  row: ChargeRowView,
  docsByPayment: Map<string, Document[]>,
) {
  return {
    id: row.key,
    /** Our payment id ("Pagar" → POST /me/charges/:paymentId/pay-link); null = not ours. */
    paymentId: row.payment?.id ?? null,
    title: row.title,
    methodLabel: row.methodLabel,
    dueDate: row.dueDate,
    status: row.status,
    open: row.open,
    amounts: row.amounts,
    /** paid | partial | overdue | open (server's rule; "hoje" em Brasília). */
    situation: row.situation,
    paidAt: row.paidAt,
    /** "Fora do Asaas · LOC-…" or the rental code. */
    meta: row.meta,
    invoiceUrl: row.invoiceUrl,
    pix: row.pix,
    attachments: (row.payment ? (docsByPayment.get(row.payment.id) ?? []) : []).map(
      (d) => ({
        id: d.id,
        category: d.category ? { id: d.category.id, name: d.category.name } : null,
        fileName: d.filename,
        url: d.url,
      }),
    ),
  };
}

/**
 * "Dia de cobrança" as the gestão and the portal print it ("Segunda-feira",
 * "Todo dia 5", "Todos os dias, exceto domingo"). Monthly/yearly anchor on the
 * last rent charge, so it needs one query per rental.
 */
export async function rentalBillingDayLabel(r: Rental): Promise<string> {
  return billingDayLabel({
    ratePeriod: r.ratePeriod,
    paymentWeekday: r.paymentWeekday,
    anchor: await container.billing.latestRentDueDate(r.id),
    skipWeekdays: r.billingSkipWeekdays,
    start: r.startDate,
  });
}
