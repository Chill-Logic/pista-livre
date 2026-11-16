import { NextResponse } from "next/server";
import { cardInstallmentOptions } from "@/core/payment-links/payment-link.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** Valor de exemplo para a tela ver o efeito da tabela (a conta é do servidor). */
const EXAMPLE_AMOUNT = 1000;

async function view() {
  const bands = await container.paymentLinks.cardFeeBands();
  return {
    bands,
    isDefault: await container.paymentLinks.cardFeeBandsAreDefault(),
    example: { amount: EXAMPLE_AMOUNT, options: cardInstallmentOptions(EXAMPLE_AMOUNT, bands, 0) },
  };
}

/**
 * GET /api/v1/settings/card-fees → {bands[{from, to, percent,
 * fixedPerInstallment}], isDefault, example{amount, options[]}}: os juros do
 * cartão no link de pagamento (Configurações › Juros do cartão).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json(await view());
});

/**
 * PUT /api/v1/settings/card-fees {bands[] | null} → o mesmo corpo do GET.
 * Faixas contíguas a partir de 1× (até 21×); null volta às taxas padrão.
 * Vale para os próximos pagamentos (links já abertos passam a usar a nova).
 */
export const PUT = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await req.json().catch(() => ({}))) as { bands?: unknown };
  await container.paymentLinks.saveCardFeeBands(body.bands ?? null);
  return NextResponse.json(await view());
});
