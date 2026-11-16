import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toPaymentLinkDto } from "../../payment-link-dto";

export const OPTIONS = preflight;

/** POST /api/v1/payment-links/:id/renew → o link com mais 7 dias (e o PIX com o vencimento novo). */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(toPaymentLinkDto(await container.paymentLinks.renew(id)));
});
