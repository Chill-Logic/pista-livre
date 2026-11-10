import type { RateQuote } from "../ports/exchange-rate.port";
import type { RateTable } from "./exchange-rate.entity";

export interface ExchangeRateRepository {
  /** The most recently fetched rate of each currency. */
  latest(): Promise<RateTable>;
  /** Stores the quotes (the same bulletin again only refreshes `fetchedAt`). */
  save(quotes: RateQuote[]): Promise<void>;
}
