import { allowsReimbursement, type Rental } from "@/core/rentals/rental.entity";

/** Rental row of the SPA list (no CPF, no billing internals). */
export function toRentalListDto(r: Rental) {
  return {
    id: r.id,
    code: r.code,
    status: r.status,
    startDate: r.startDate,
    endDate: r.endDate,
    rate: r.rate,
    ratePeriod: r.ratePeriod,
    customer: { id: r.customer.id, name: r.customer.name },
    vehicle: {
      id: r.vehicle.id,
      plate: r.vehicle.plate,
      year: r.vehicle.year,
      brand: { name: r.vehicle.brand },
      model: { name: r.vehicle.model },
    },
  };
}

/** Detail = the list row + caução and billing setup. */
export function toRentalDetailDto(r: Rental) {
  return {
    ...toRentalListDto(r),
    source: r.source,
    notes: r.notes,
    /** Vehicle handover (calendar date): rent counts from it. */
    handoverAt: r.handoverAt,
    paymentMethod: r.paymentMethod,
    paymentWeekday: r.paymentWeekday,
    billingChannel: r.billingChannel,
    autoBillingEnabled: r.autoBillingEnabled,
    cautionAutoBilling: r.cautionAutoBilling,
    maintenanceRule: r.maintenanceRule,
    /** The customer may ask for a refund (always on COMPANY). */
    allowsReimbursement: allowsReimbursement(r),
    rentBillingTiming: r.rentBillingTiming,
    billingSkipWeekdays: r.billingSkipWeekdays,
    caution: r.cautionType
      ? {
          type: r.cautionType,
          total: r.cautionTotal,
          installmentValue: r.cautionInstallmentValue,
          weekday: r.cautionWeekday,
          installments: r.cautionInstallments,
        }
      : null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}
