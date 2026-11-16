import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toPaymentLinkDto } from "@/app/api/v1/payment-links/payment-link-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/charges/:paymentId/pay-link → o link público de pagamento da
 * cobrança (criado na 1ª vez, o mesmo depois; não vence). Só cobrança do
 * Asaas em aberto; a do saldo devedor devolve o link do saldo.
 */
export const POST = apiRoute<{ params: Promise<{ paymentId: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { paymentId } = await params;
  const link = await container.paymentLinks.linkForCharge(paymentId, staff.id);
  return NextResponse.json(toPaymentLinkDto(link));
});
