import type { AsaasInvoiceRef } from "@/core/ports/payment-read.port";

/** An NFS-e as the staff SPA sees it (read-through from Asaas; nothing of ours). */
export function toInvoiceDto(inv: AsaasInvoiceRef) {
  return {
    id: inv.id,
    status: inv.status,
    number: inv.number,
    value: inv.value,
    serviceDescription: inv.serviceDescription,
    effectiveDate: inv.effectiveDate,
    pdfUrl: inv.pdfUrl,
    /** Our rentalId when it's tied to a rental; null = loose (linkable). */
    rentalId: inv.externalReference,
  };
}
