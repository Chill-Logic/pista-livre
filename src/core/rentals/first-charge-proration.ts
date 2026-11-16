import type { Rental } from "./rental.entity";
import { isoDay, rateSegmentsOf, rentCountStartOf, rentCycleAt, segmentOn, type RateSegment } from "./rate-segments";

/**
 * 1ª cobrança proporcional. No pós-pago, a 1ª cobrança cobre do início da
 * locação até o vencimento escolhido; quando esse pedaço é menor que um ciclo
 * (começou dia 11/11, a 1ª vence 05/12), dá para cobrar só os dias corridos
 * em vez do ciclo inteiro.
 *
 * A conta é a mesma do período quebrado da troca de vencimento: valor ÷ dias
 * do ciclo que começa no início da locação × dias do pedaço. Para o extrato e
 * a cobrança automática enxergarem o mesmo pedaço, a escolha grava um trecho
 * que começa um ciclo novo no dia seguinte ao vencimento (`segment`) e a conta
 * da conciliação passa a contar do início da locação.
 *
 * Pedaço MAIOR que um ciclo (começou 13/11, a 1ª semanal vence 23/11): sem
 * isso, a 1ª cobrança cobria só a semana 17–23 e os dias 13–16 ficavam sem
 * cobrança nenhuma (a automação não volta atrás). Então a 1ª cobrança pode
 * levar tudo do início ao vencimento: os ciclos a partir do início, o último
 * cortado no vencimento (`extended`, com `uncoveredThrough` = até onde ficaria
 * sem cobrar se a pessoa escolher só o ciclo).
 *
 * Só vale no pós-pago e fora da diária (na diária não há ciclo a quebrar; no
 * pré-pago a 1ª cobrança já cobre do vencimento em diante).
 */
export interface FirstChargeProration {
  /** O ciclo inteiro (o que sai sem a escolha). */
  full: number;
  /** Os dias do pedaço (do início da locação ao vencimento). */
  prorated: number;
  /** O pedaço passa de um ciclo: a 1ª cobrança leva o ciclo E os dias de antes. */
  extended: boolean;
  /** extended: escolhendo só o ciclo, do início até este dia fica sem cobrança. */
  uncoveredThrough: string | null;
  /** yyyy-mm-dd: o pedaço vai do início da locação ao vencimento. */
  from: string;
  through: string;
  days: number;
  /** Dias do ciclo usado na conta. */
  cycleDays: number;
  /** O trecho que começa o ciclo seguinte no dia depois do vencimento. */
  segment: RateSegment;
}

const DAY_MS = 86_400_000;
const utcDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);

/** O começo natural do ciclo pós-pago que vence em `due` (um período antes, +1 dia). */
function naturalCycleStart(due: Date, period: RateSegment["ratePeriod"]): Date {
  switch (period) {
    case "WEEKLY":
      return addDays(due, -6);
    case "MONTHLY":
      return addDays(new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth() - 1, due.getUTCDate())), 1);
    case "YEARLY":
      return addDays(new Date(Date.UTC(due.getUTCFullYear() - 1, due.getUTCMonth(), due.getUTCDate())), 1);
    default:
      return due;
  }
}

/** O dia seguinte ao fim de um período começado em `start`. */
function periodAfter(start: Date, period: RateSegment["ratePeriod"]): Date {
  switch (period) {
    case "WEEKLY":
      return addDays(start, 7);
    case "MONTHLY":
      return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate()));
    case "YEARLY":
      return new Date(Date.UTC(start.getUTCFullYear() + 1, start.getUTCMonth(), start.getUTCDate()));
    default:
      return addDays(start, 1);
  }
}

/**
 * Sem nenhuma cobrança de aluguel ainda, os cortes de ciclo (`restart`) que
 * sobraram de uma tentativa anterior de habilitar (ligou com proporcional e
 * desligou) não valem mais: a 1ª cobrança escolhida agora é que ancora a
 * série. Mantê-los fazia o vencimento igual ao corte velho sumir com o
 * proporcional e os outros misturarem a conta (caso LOC-ZX8J3HYG, 16/11).
 */
export function withoutStaleRestarts(rental: Rental): Rental {
  const kept = rateSegmentsOf(rental).filter((s) => !s.restart);
  return { ...rental, rateSegments: kept } as Rental;
}

/**
 * null = não cabe proporcional (diária, pré-pago, ou o pedaço é exatamente um
 * ciclo). `fresh` = a locação não tem cobrança de aluguel: cortes antigos são
 * ignorados (`withoutStaleRestarts`).
 */
export function firstChargeProration(
  input: Rental,
  firstDue: Date,
  opts: { fresh?: boolean } = {},
): FirstChargeProration | null {
  const rental = opts.fresh ? withoutStaleRestarts(input) : input;
  if (rental.rentBillingTiming !== "CYCLE_END") return null;
  const due = utcDay(firstDue);
  const start = utcDay(rentCountStartOf(rental));
  if (due < start) return null;
  const seg = segmentOn(rental, due);
  if (seg.ratePeriod === "DAILY") return null;
  const naturalStart = naturalCycleStart(due, seg.ratePeriod);
  // Exatamente um ciclo: a cobrança inteira já é a conta certa.
  if (start.getTime() === naturalStart.getTime()) return null;
  const extended = start < naturalStart;

  const segments = rateSegmentsOf(rental);
  const next = addDays(due, 1);
  // Um trecho já gravado depois do vencimento: não dá para encaixar o corte.
  if (segments.some((s) => s.from >= isoDay(next))) return null;
  const segment: RateSegment = { ...seg, from: isoDay(next), restart: true };
  const planned = { ...rental, rateSegments: [...segments, segment] } as Rental;
  // Do início ao vencimento: um ciclo cortado (pedaço curto) ou vários, o
  // último cortado no vencimento (pedaço maior que um ciclo).
  let amount = 0;
  for (let d = start; d <= due; ) {
    const cycle = rentCycleAt(planned, d, "CYCLE_END");
    amount += cycle.amount;
    d = addDays(utcDay(cycle.end), 1);
  }
  const days = Math.round((due.getTime() - start.getTime()) / DAY_MS) + 1;
  // O ciclo que começaria no início da locação: a conta é valor ÷ dias dele.
  const cycleDays = Math.round((periodAfter(start, seg.ratePeriod).getTime() - start.getTime()) / DAY_MS);
  return {
    full: seg.rate,
    prorated: Math.round(amount * 100) / 100,
    extended,
    uncoveredThrough: extended ? isoDay(addDays(naturalStart, -1)) : null,
    from: isoDay(start),
    through: isoDay(due),
    days,
    cycleDays,
    segment,
  };
}
