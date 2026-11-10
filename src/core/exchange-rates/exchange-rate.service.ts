import type { ExchangeRateProvider } from "../ports/exchange-rate.port";
import { FOREIGN_CURRENCIES, type ForeignCurrency } from "../shared/currency";
import type { PaymentCardRepository } from "../payment-cards/payment-card.repository";
import type { RateTable } from "./exchange-rate.entity";
import type { ExchangeRateRepository } from "./exchange-rate.repository";
import { conversionFor, toBrl, type Conversion, type FxTable, type PaidWith } from "./fx";

/** A stored rate older than this is fetched again (on the next read). */
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** After a failed fetch, wait this long before trying again. */
const RETRY_MS = 30 * 60 * 1000;

export interface Quote {
  currency: ForeignCurrency;
  amount: number;
  conversion: Conversion | null;
  /** null = no rate to convert. */
  brl: number | null;
}

/**
 * Today's rates, kept in the database: read from there, refreshed from the
 * provider when stale. Offline, the last good rate keeps working.
 */
export class ExchangeRateService {
  private lastAttempt = 0;
  private refreshing: Promise<void> | null = null;

  constructor(
    private readonly repo: ExchangeRateRepository,
    private readonly provider: ExchangeRateProvider,
    private readonly cards: PaymentCardRepository,
  ) {}

  async rates(now: Date = new Date()): Promise<RateTable> {
    const stored = await this.repo.latest();
    if (!this.isStale(stored, now) || now.getTime() - this.lastAttempt < RETRY_MS) {
      return stored;
    }
    this.refreshing ??= this.refresh(now).finally(() => {
      this.refreshing = null;
    });
    await this.refreshing;
    return this.repo.latest();
  }

  /** Rates + card surcharges: what every conversion needs. */
  async table(now: Date = new Date()): Promise<FxTable> {
    const [rates, cards] = await Promise.all([this.rates(now), this.cards.list()]);
    return {
      rates,
      cardSurcharges: new Map(cards.map((c) => [c.id, c.foreignSurchargePercent])),
    };
  }

  async quote(amount: number, cost: PaidWith & { currency: ForeignCurrency }): Promise<Quote> {
    const table = await this.table();
    return {
      currency: cost.currency,
      amount,
      conversion: conversionFor(table, cost),
      brl: toBrl(table, amount, cost),
    };
  }

  private isStale(stored: RateTable, now: Date): boolean {
    return FOREIGN_CURRENCIES.some((c) => {
      const rate = stored[c];
      return !rate || now.getTime() - rate.fetchedAt.getTime() > MAX_AGE_MS;
    });
  }

  private async refresh(now: Date): Promise<void> {
    this.lastAttempt = now.getTime();
    try {
      const quotes = await this.provider.latest(FOREIGN_CURRENCIES);
      if (quotes.length > 0) await this.repo.save(quotes);
    } catch (error) {
      console.warn("[fx] cotação indisponível, segue a última guardada:", error);
    }
  }
}
