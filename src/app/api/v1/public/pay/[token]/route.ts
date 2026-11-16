import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { guardPublicRate } from "../../public-dto";
import { toPublicPaymentDto } from "./public-pay-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/public/pay/:token → o checkout do saldo devedor, SEM login (o
 * token é a credencial): estado (OPEN/EXPIRED/PAID), 1º nome, descrição, valor,
 * validade, o PIX (QR + copia e cola) e as parcelas do cartão com os juros.
 * Token inexistente ou cancelado = 404 (o mesmo para os dois).
 */
export const GET = apiRoute<{ params: Promise<{ token: string }> }>(async (req, { params }) => {
  guardPublicRate(req, "public-pay", 60);
  const { token } = await params;
  return NextResponse.json(await toPublicPaymentDto(await container.paymentLinks.publicView(token)));
});
