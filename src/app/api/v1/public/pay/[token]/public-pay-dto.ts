import type { PublicPaymentLink } from "@/core/payment-links/payment-link.service";
import { container } from "@/infra/container";

/** O checkout como o pagador vê: o mínimo do link + o contato da locadora. */
export async function toPublicPaymentDto(view: PublicPaymentLink) {
  const company = await container.company.getCurrent().catch(() => null);
  return {
    state: view.state,
    firstName: view.firstName,
    description: view.description,
    amount: view.amount,
    expiresAt: view.expiresAt,
    pix: view.pix ? { payload: view.pix.payload, encodedImage: view.pix.encodedImage } : null,
    /** O PIX não carregou agora (Asaas fora do ar): a página avisa. null = ok. */
    pixError: view.pixError,
    cardOptions: view.cardOptions,
    cardBlocked: view.cardBlocked,
    paidMethod: view.paidMethod,
    paidAt: view.paidAt,
    company: {
      name: company?.tradeName ?? company?.legalName ?? null,
      whatsapp: company?.whatsapp ?? null,
    },
  };
}
