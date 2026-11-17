import type { Document } from "@/core/documents/document.entity";
import {
  isManualPayment,
  isSurchargeFreePayment,
  paymentAmounts,
  type Payment,
} from "@/core/payments/payment.entity";
import { container } from "@/infra/container";
import { rentDiscountsFor } from "@/lib/rent-discounts";

/**
 * A charge as the staff SPA sees it — the item of GET /rentals/:id/charges and
 * the body of every charge write, so the front updates its cache without a
 * refetch. `amounts` is computed here (multa/juros accrued until today,
 * shortfall of a partial payment, minus the house discount that covered it):
 * the SPA never re-implements money rules.
 */
export function toChargeDto(c: Payment, attachments: Document[], discount = 0) {
  return {
    id: c.id,
    rentalId: c.rentalId,
    customerId: c.customerId,
    purpose: c.purpose,
    label: c.label,
    method: c.method,
    status: c.status,
    /** "asaas" (gateway) | "manual" (fora do Asaas, sem fatura nem pix). */
    channel: isManualPayment(c) ? "manual" : "asaas",
    amount: c.amount,
    dueDate: c.dueDate,
    referenceDate: c.referenceDate,
    finePercent: c.finePercent,
    interestPercent: c.interestPercent,
    surchargeFree: isSurchargeFreePayment(c),
    paidValue: c.paidValue,
    paidAt: c.paidAt,
    settledByReceipt: c.settledByReceipt,
    /** O link de pagamento oferece cartão (juros por conta do pagador). */
    acceptsCard: c.acceptsCard,
    cardInstallments: c.cardInstallments,
    cardPassFees: c.cardPassFees,
    cardPassInstallmentFee: c.cardPassInstallmentFee,
    cardPassAnticipation: c.cardPassAnticipation,
    amounts: paymentAmounts(c, new Date(), discount),
    invoiceUrl: c.invoiceUrl,
    pix: c.pix ?? null,
    attachments: attachments
      .filter((d) => d.ownerId === c.id)
      .map((d) => ({
        id: d.id,
        category: d.category ? { id: d.category.id, name: d.category.name } : null,
        fileName: d.filename,
        url: d.url,
      })),
    createdAt: c.createdAt,
  };
}

/** Charges → DTOs, loading their attachments in one query. */
export async function chargeDtos(charges: Payment[]) {
  const [attachments, discounts] = await Promise.all([
    container.documents.listByOwnerIds(
      "PAYMENT",
      charges.map((c) => c.id),
    ),
    rentDiscountsFor(charges),
  ]);
  return charges.map((c) => toChargeDto(c, attachments, discounts.get(c.id)));
}

/** One charge, re-read (fresh status/pix) → DTO. */
export async function chargeDtoById(paymentId: string) {
  const [dto] = await chargeDtos([await container.billing.getCharge(paymentId)]);
  return dto;
}
