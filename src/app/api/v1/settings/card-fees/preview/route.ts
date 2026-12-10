import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import {
  cardAnticipationOrDefault,
  parseCardAnticipation,
  parseCardFeeBands,
} from "@/core/payment-links/card-fee-config";
import {
  cardInstallmentOptions,
  NO_ANTICIPATION,
} from "@/core/payment-links/payment-link.entity";
import { withReceived } from "@/core/payment-links/provider-card-fees";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/settings/card-fees/preview {bands?, anticipation?, amount?,
 * passAnticipation?} →
 * {amount, options[]}: a tabela de Configurações › Juros do cartão aplicada a
 * um valor SEM salvar (a tela mostra o efeito enquanto a pessoa digita; a
 * conta é do servidor). Ausente = o que está salvo; amount padrão R$ 1.000.
 * Faixas inválidas → 422 com a mensagem da validação.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as {
    bands?: unknown;
    anticipation?: unknown;
    amount?: unknown;
    /** Repassar a antecipação no exemplo (padrão: não, como a cobrança nasce). */
    passAnticipation?: unknown;
  };
  const amount =
    body.amount == null ? 1000 : Math.round(Number(body.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
    throw new ValidationError("Valor do exemplo inválido.", {
      amount: "Informe um valor maior que zero",
    });
  }
  const bands =
    body.bands == null
      ? await container.paymentLinks.cardFeeBands()
      : parseCardFeeBands(body.bands);
  const anticipation =
    body.anticipation == null
      ? cardAnticipationOrDefault(
          await container.paymentLinks.cardAnticipation(),
        )
      : parseCardAnticipation(body.anticipation);
  const asaas = await container.paymentLinks.providerCardFees();
  return NextResponse.json({
    amount,
    options: withReceived(
      cardInstallmentOptions(
        amount,
        bands,
        0,
        body.passAnticipation === true ? anticipation : NO_ANTICIPATION,
      ),
      asaas,
    ),
  });
});
