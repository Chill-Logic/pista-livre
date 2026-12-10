import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import {
  cardInstallmentOptions,
  NO_ANTICIPATION,
} from "@/core/payment-links/payment-link.entity";
import { withReceived } from "@/core/payment-links/provider-card-fees";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** Valor de exemplo para a tela ver o efeito da tabela (a conta é do servidor). */
const EXAMPLE_AMOUNT = 1000;

async function view() {
  const bands = await container.paymentLinks.cardFeeBands();
  const anticipation = await container.paymentLinks.cardAnticipation();
  const asaas = await container.paymentLinks.providerCardFees();
  return {
    bands,
    anticipation,
    /** As taxas da conta no Asaas (null = não respondeu). */
    asaas,
    isDefault: await container.paymentLinks.cardFeeBandsAreDefault(),
    example: {
      amount: EXAMPLE_AMOUNT,
      options: withReceived(
        // Como a cobrança nasce por padrão: sem a antecipação repassada.
        cardInstallmentOptions(EXAMPLE_AMOUNT, bands, 0, NO_ANTICIPATION),
        asaas,
      ),
    },
  };
}

/**
 * GET /api/v1/settings/card-fees → {bands[{from, to, percent,
 * fixedPerInstallment}], anticipation{single, installments}, asaas{bands,
 * regularBands, promoUntil, anticipation} | null, isDefault, example{amount,
 * options[{…, received}]}} — `received` = o que a empresa recebe depois da
 * taxa REAL do Asaas (sem antecipação): os juros do
 * cartão no link de pagamento (Configurações › Juros do cartão).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json(await view());
});

/**
 * PUT /api/v1/settings/card-fees {bands[] | null, anticipation?{single,
 * installments} | null} → o mesmo corpo do GET. Antecipação em % ao mês (à
 * vista / parcelado) embutida nos juros; ausente = não mexe, null/0 = não embute.
 * Faixas contíguas a partir de 1× (até 21×); null volta às taxas padrão.
 * Vale para os próximos pagamentos (links já abertos passam a usar a nova).
 */
export const PUT = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as {
    bands?: unknown;
    anticipation?: unknown;
  };
  await container.paymentLinks.saveCardFeeBands(body.bands ?? null);
  if (body.anticipation !== undefined) {
    await container.paymentLinks.saveCardAnticipation(body.anticipation);
  }
  return NextResponse.json(await view());
});
