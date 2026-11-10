import type { ForeignCurrency } from "../shared/currency";

export interface RateQuote {
  currency: ForeignCurrency;
  rate: number;
  quotedAt: Date;
  source: string;
}

/** Where today's rates come from (Banco Central, a market API…). */
export interface ExchangeRateProvider {
  /** The latest quote of each currency it could get (may miss some). */
  latest(currencies: readonly ForeignCurrency[]): Promise<RateQuote[]>;
}
