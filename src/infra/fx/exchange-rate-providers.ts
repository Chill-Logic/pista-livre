import type { ExchangeRateProvider, RateQuote } from "@/core/ports/exchange-rate.port";
import type { ForeignCurrency } from "@/core/shared/currency";

const TIMEOUT_MS = 5000;

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

/** "2026-11-09 13:07:28.79" in Brasília (UTC−3, no DST) → Date. */
function brasiliaDateTime(value: string): Date {
  const [day, time = "00:00:00"] = value.trim().split(" ");
  return new Date(`${day}T${time.slice(0, 8)}-03:00`);
}

/** MM-DD-YYYY, the date format of the PTAX OData API. */
function ptaxDate(date: Date): string {
  const [y, m, d] = date.toISOString().slice(0, 10).split("-");
  return `${m}-${d}-${y}`;
}

/**
 * Banco Central's PTAX (official, selling rate). It has no weekend/holiday
 * bulletins, so it asks for the last 7 days and takes the latest one.
 */
export class BcbPtaxProvider implements ExchangeRateProvider {
  async latest(currencies: readonly ForeignCurrency[]): Promise<RateQuote[]> {
    const end = new Date();
    const start = new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
    const quotes = await Promise.all(
      currencies.map(async (currency): Promise<RateQuote | null> => {
        const url =
          "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/" +
          "CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)" +
          `?@moeda='${currency}'&@dataInicial='${ptaxDate(start)}'&@dataFinalCotacao='${ptaxDate(end)}'` +
          "&$format=json&$select=cotacaoVenda,dataHoraCotacao";
        const body = (await getJson(url)) as {
          value?: { cotacaoVenda: number; dataHoraCotacao: string }[];
        };
        const last = body.value?.at(-1);
        if (!last || !(last.cotacaoVenda > 0)) return null;
        return {
          currency,
          rate: last.cotacaoVenda,
          quotedAt: brasiliaDateTime(last.dataHoraCotacao),
          source: "BCB_PTAX",
        };
      }),
    );
    return quotes.filter((q): q is RateQuote => q !== null);
  }
}

/** AwesomeAPI (market, intraday; selling = `ask`). The backup source. */
export class AwesomeApiProvider implements ExchangeRateProvider {
  async latest(currencies: readonly ForeignCurrency[]): Promise<RateQuote[]> {
    const pairs = currencies.map((c) => `${c}-BRL`).join(",");
    const body = (await getJson(`https://economia.awesomeapi.com.br/json/last/${pairs}`)) as Record<
      string,
      { ask: string; create_date: string } | undefined
    >;
    return currencies.flatMap((currency) => {
      const row = body[`${currency}BRL`];
      const rate = Number(row?.ask);
      if (!row || !(rate > 0)) return [];
      return [{ currency, rate, quotedAt: brasiliaDateTime(row.create_date), source: "AWESOMEAPI" }];
    });
  }
}

/** Tries each provider in order; a currency missing from one comes from the next. */
export class FallbackExchangeRateProvider implements ExchangeRateProvider {
  constructor(private readonly providers: ExchangeRateProvider[]) {}

  async latest(currencies: readonly ForeignCurrency[]): Promise<RateQuote[]> {
    const found: RateQuote[] = [];
    let missing = [...currencies];
    for (const provider of this.providers) {
      if (missing.length === 0) break;
      try {
        const quotes = await provider.latest(missing);
        found.push(...quotes);
        missing = missing.filter((c) => !quotes.some((q) => q.currency === c));
      } catch (error) {
        console.warn("[fx] fonte de cotação falhou, tentando a próxima:", error);
      }
    }
    return found;
  }
}
