import type { ForeignCurrency } from "../shared/currency";

/** Reais per 1 unit of a currency (selling rate), as a source quoted it. */
export interface ExchangeRate {
  currency: ForeignCurrency;
  rate: number;
  /** When the source quoted it (the bulletin's time). */
  quotedAt: Date;
  /** BCB_PTAX | AWESOMEAPI. */
  source: string;
  fetchedAt: Date;
}

/** The latest rate of each foreign currency (absent = never fetched). */
export type RateTable = Partial<Record<ForeignCurrency, ExchangeRate>>;
