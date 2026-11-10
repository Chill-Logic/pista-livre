import {
  isForeignCurrency,
  usesCard,
  type Currency,
  type ExpensePaymentMethod,
} from "../shared/currency";
import type { RateTable } from "./exchange-rate.entity";

// Converting a cost to reais: today's rate × (1 + the card's surcharge). Pure,
// so the month's bills, the projection and the screens all do the same math.

/** What decides how a cost converts: its currency and how it's paid. */
export interface PaidWith {
  currency: Currency;
  paymentMethod: ExpensePaymentMethod | null;
  paymentCardId: string | null;
}

/** The rates plus each card's foreign-purchase surcharge (%). */
export interface FxTable {
  rates: RateTable;
  cardSurcharges: Map<string, number>;
}

/** How a foreign amount became reais (shown next to the estimate). */
export interface Conversion {
  currency: Exclude<Currency, "BRL">;
  rate: number;
  quotedAt: Date;
  source: string;
  /** The card's IOF + spread (0 when not paid by card). */
  surchargePercent: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const emptyFxTable = (): FxTable => ({ rates: {}, cardSurcharges: new Map() });

/** The surcharge a cost pays: only by card, only on a foreign currency. */
export function surchargeFor(table: FxTable, cost: PaidWith): number {
  if (!isForeignCurrency(cost.currency) || !usesCard(cost.paymentMethod)) return 0;
  return cost.paymentCardId ? (table.cardSurcharges.get(cost.paymentCardId) ?? 0) : 0;
}

/** null for reais, or when the currency was never quoted. */
export function conversionFor(table: FxTable, cost: PaidWith): Conversion | null {
  if (!isForeignCurrency(cost.currency)) return null;
  const rate = table.rates[cost.currency];
  if (!rate) return null;
  return {
    currency: cost.currency,
    rate: rate.rate,
    quotedAt: rate.quotedAt,
    source: rate.source,
    surchargePercent: surchargeFor(table, cost),
  };
}

/** Reais of an amount in the cost's currency (null = no rate to convert). */
export function toBrl(table: FxTable, amount: number, cost: PaidWith): number | null {
  if (!isForeignCurrency(cost.currency)) return amount;
  const conversion = conversionFor(table, cost);
  if (!conversion) return null;
  return round2(amount * conversion.rate * (1 + conversion.surchargePercent / 100));
}

/** The rate that actually left the cash: reais paid ÷ the foreign amount. */
export function effectiveRate(brl: number, foreignAmount: number): number | null {
  if (!(foreignAmount > 0)) return null;
  return Math.round((brl / foreignAmount) * 1e6) / 1e6;
}
