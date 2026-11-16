import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toPaymentLinkDto } from "../../payment-link-dto";

export const OPTIONS = preflight;

/** POST /api/v1/payment-links/:id/cancel → o link cancelado (o PIX dele é removido; o saldo segue no razão). */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(toPaymentLinkDto(await container.paymentLinks.cancel(id)));
});
