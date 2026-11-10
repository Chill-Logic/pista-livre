import type { PrismaClient } from "@prisma/client";
import type { RateTable } from "@/core/exchange-rates/exchange-rate.entity";
import type { ExchangeRateRepository } from "@/core/exchange-rates/exchange-rate.repository";
import type { RateQuote } from "@/core/ports/exchange-rate.port";
import { FOREIGN_CURRENCIES } from "@/core/shared/currency";

export class PrismaExchangeRateRepository implements ExchangeRateRepository {
  constructor(private readonly db: PrismaClient) {}

  async latest(): Promise<RateTable> {
    const rows = await Promise.all(
      FOREIGN_CURRENCIES.map((currency) =>
        this.db.exchangeRate.findFirst({
          where: { currency },
          orderBy: [{ fetchedAt: "desc" }, { quotedAt: "desc" }],
        }),
      ),
    );
    const table: RateTable = {};
    for (const r of rows) {
      if (!r || r.currency === "BRL") continue;
      table[r.currency] = {
        currency: r.currency,
        rate: r.rate.toNumber(),
        quotedAt: r.quotedAt,
        source: r.source,
        fetchedAt: r.fetchedAt,
      };
    }
    return table;
  }

  async save(quotes: RateQuote[]): Promise<void> {
    const fetchedAt = new Date();
    for (const q of quotes) {
      await this.db.exchangeRate.upsert({
        where: {
          currency_quotedAt_source: { currency: q.currency, quotedAt: q.quotedAt, source: q.source },
        },
        update: { fetchedAt },
        create: { currency: q.currency, rate: q.rate, quotedAt: q.quotedAt, source: q.source, fetchedAt },
      });
    }
  }
}
