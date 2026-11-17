import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readJson } from "../../charge-write";
import { chargeDtoById } from "../../charge-dto";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/charges/:paymentId/accepts-card {acceptsCard, cardInstallments?}
 * → a cobrança. `cardInstallments` = no cartão, oferece parcelar (ausente =
 * mantém; sem cartão, sempre false). Liga
 * ou desliga o cartão no link de pagamento dela (juros do parcelamento por
 * conta do pagador) — vale para qualquer cobrança, de onde ela tiver vindo.
 */
export const PUT = apiRoute<{ params: Promise<{ paymentId: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { paymentId } = await params;
  const body = await readJson(req);
  if (typeof body.acceptsCard !== "boolean") {
    throw new ValidationError("Dados inválidos", { acceptsCard: "Informe se aceita cartão" });
  }
  const installments =
    typeof body.cardInstallments === "boolean" ? body.cardInstallments : undefined;
  await container.billing.setAcceptsCard(paymentId, body.acceptsCard, installments);
  return NextResponse.json(await chargeDtoById(paymentId));
});
