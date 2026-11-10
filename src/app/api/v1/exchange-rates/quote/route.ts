import { NextResponse } from "next/server";
import {
  EXPENSE_PAYMENT_METHODS,
  FOREIGN_CURRENCIES,
  type ExpensePaymentMethod,
  type ForeignCurrency,
} from "@/core/shared/currency";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/exchange-rates/quote?currency=USD|EUR&amount=&paymentMethod=&paymentCardId=
 * → {currency, amount, conversion{currency, rate, quotedAt, source,
 * surchargePercent}|null, brl|null}. The reais an amount should cost today:
 * rate × (1 + the card's IOF/spread, when paid by card). The SPA prefills the
 * "Valor em R$" with it — the math stays here. null = no rate yet.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const params = new URL(req.url).searchParams;
  const currency = params.get("currency") as ForeignCurrency;
  const amount = Number(params.get("amount"));
  const method = params.get("paymentMethod") || null;
  if (!FOREIGN_CURRENCIES.includes(currency)) {
    throw new ValidationError("Dados inválidos", { currency: "Moeda inválida" });
  }
  if (!Number.isFinite(amount) || amount < 0) {
    throw new ValidationError("Dados inválidos", { amount: "Valor inválido" });
  }
  if (method && !EXPENSE_PAYMENT_METHODS.includes(method as ExpensePaymentMethod)) {
    throw new ValidationError("Dados inválidos", { paymentMethod: "Forma de pagamento inválida" });
  }
  const quote = await container.exchangeRates.quote(amount, {
    currency,
    paymentMethod: method as ExpensePaymentMethod | null,
    paymentCardId: params.get("paymentCardId") || null,
  });
  return NextResponse.json(quote);
});
