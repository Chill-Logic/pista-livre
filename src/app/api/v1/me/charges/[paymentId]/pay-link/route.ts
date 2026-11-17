import { NextResponse } from "next/server";
import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { paymentLinkUrl } from "@/app/api/v1/payment-links/payment-link-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/me/charges/:paymentId/pay-link → {token, url}: o "Pagar" do
 * portal. Abre o NOSSO checkout (PIX, e cartão se a cobrança aceitar) em vez
 * da fatura do Asaas. Só cobrança do próprio cliente, do Asaas e em aberto
 * (a mesma regra do link da gestão; o link é o mesmo se já existir).
 */
export const POST = apiRoute<{ params: Promise<{ paymentId: string }> }>(async (req, { params }) => {
  const customer = await requireBearerCustomer(req);
  const { paymentId } = await params;
  const charge = await container.billing.findPaymentById(paymentId);
  let owner = charge?.customerId ?? null;
  if (charge && !owner && charge.rentalId) {
    owner = (await container.rentals.getById(charge.rentalId)).customer.id;
  }
  // Cobrança de outra pessoa = não existe (não revela que existe).
  if (!charge || owner !== customer.id) throw new NotFoundError("Cobrança", paymentId);
  const link = await container.paymentLinks.linkForCharge(paymentId, null);
  return NextResponse.json({ token: link.token, url: paymentLinkUrl(link.token) });
});
