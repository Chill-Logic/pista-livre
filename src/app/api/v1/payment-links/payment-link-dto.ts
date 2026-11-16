import { paymentLinkState, type PaymentLink } from "@/core/payment-links/payment-link.entity";
import { env } from "@/infra/config/env";

/** O endereço público (app.cliente, sem login): quem tem, paga. */
export const paymentLinkUrl = (token: string) =>
  `${env.SPA_CLIENTE_URL.replace(/\/$/, "")}/pagar/${encodeURIComponent(token)}`;

/** O link como a EQUIPE vê (com o histórico das cobranças agrupadas). */
export function toPaymentLinkDto(link: PaymentLink, now = new Date()) {
  return {
    id: link.id,
    url: paymentLinkUrl(link.token),
    state: paymentLinkState(link, now),
    amount: link.amount,
    description: link.description,
    referenceDate: link.referenceDate,
    expiresAt: link.expiresAt,
    paidMethod: link.paidMethod,
    paidAt: link.paidAt,
    installments: link.installments,
    grossAmount: link.grossAmount,
    cardLast4: link.cardLast4,
    cardBrand: link.cardBrand,
    groupedCharges: link.groupedCharges,
    renewCount: link.renewCount,
    canceledAt: link.canceledAt,
    createdAt: link.createdAt,
  };
}
