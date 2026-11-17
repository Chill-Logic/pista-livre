import { NextResponse } from "next/server";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readJson } from "@/app/api/v1/charges/charge-write";
import { toPaymentLinkDto } from "@/app/api/v1/payment-links/payment-link-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/payment-links → {balance, charges[] (as que serão
 * agrupadas), openLink, items[]}: a prévia de "Cobrar o saldo devedor" e o
 * histórico de links da locação.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const [preview, items] = await Promise.all([
    container.paymentLinks.preview(id),
    container.paymentLinks.listByRental(id),
  ]);
  return NextResponse.json({
    balance: preview.balance,
    charges: preview.charges,
    uncharged: preview.uncharged,
    adjustment: preview.adjustment,
    surcharge: preview.surcharge,
    total: preview.total,
    openLink: preview.openLink ? toPaymentLinkDto(preview.openLink) : null,
    items: items.map((l) => toPaymentLinkDto(l)),
  });
});

/**
 * POST /api/v1/rentals/:id/payment-links {amount?, acceptsCard?} → 201 o link. IK. Cria o
 * PIX do saldo no Asaas e AGRUPA as cobranças de aluguel em aberto (removidas
 * no Asaas, restauráveis lá; o retrato fica no link). 409 com link já aberto.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  return idempotent(req, staff.id, async () => {
    const body = await readJson(req);
    let amount: number | null = null;
    if (body.amount != null && body.amount !== "") {
      amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new ValidationError("Dados inválidos", { amount: "Informe um valor maior que zero" });
      }
    }
    const link = await container.paymentLinks.create({
      rentalId: id,
      amount,
      acceptsCard: body.acceptsCard === true,
      cardInstallments: body.cardInstallments === true,
      cardPassFees: body.cardPassFees !== false,
      cardPassInstallmentFee: body.cardPassInstallmentFee !== false,
      cardPassAnticipation: body.cardPassAnticipation !== false,
      userId: staff.id,
    });
    return NextResponse.json(toPaymentLinkDto(link), { status: 201 });
  }, apiErrorResponse);
});
