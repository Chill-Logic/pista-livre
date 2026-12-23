import type { RatePeriod } from "../vehicles/vehicle.entity";
import type { Rental, RentBillingTiming } from "./rental.entity";
import { billingStartOf } from "./rental.entity";
import { dueDayFor } from "../shared/business-day";
import { CONTRACT_WEEKS_PER_PERIOD } from "../shared/period-conversions";

/**
 * Trecho da linha do tempo de valores da locação: a partir de `from`, vale
 * `rate` por `ratePeriod` e, dele, `debtShare` por `debtSharePeriod` é parcela
 * de débito do cliente. O operador digita como fala ("450 por semana", "1.800
 * por mês", "145 por semana de débito numa diária") — a conversão por dia fica
 * aqui dentro.
 *
 * Por que trechos: cada dia é calculado com o valor VIGENTE NAQUELE DIA. Mudar
 * valor ou periodicidade amanhã não reescreve o que já passou. Trecho só se
 * acrescenta no fim; mexer no passado é desfazer o último, explicitamente.
 */
export interface RateSegment {
  /** yyyy-mm-dd (data de calendário). */
  from: string;
  rate: number;
  ratePeriod: RatePeriod;
  /** Parte do valor que abate débito do cliente (0 = nenhuma). */
  debtShare: number;
  debtSharePeriod: RatePeriod;
  /**
   * Um ciclo novo começa aqui mesmo sem trocar a periodicidade (troca de
   * vencimento: semanal de segunda para quinta, mensal do dia 10 para o 5).
   * O ciclo velho é cortado na véspera e cobrado proporcional.
   */
  restart?: boolean;
}

const DAY_MS = 86_400_000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const utcDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);

/** Quantas semanas cabem num período (convenção do contrato: mês = 52/12 semanas). */
const WEEKS_PER = CONTRACT_WEEKS_PER_PERIOD;

/** Os trechos da locação, em ordem; sem nenhum, um só com o valor atual. */
export function rateSegmentsOf(rental: Rental): RateSegment[] {
  if (!rental.rateSegments.length) {
    return [
      {
        from: dayKey(new Date(rental.startDate)),
        rate: rental.rate,
        ratePeriod: rental.ratePeriod,
        debtShare: 0,
        debtSharePeriod: "WEEKLY",
      },
    ];
  }
  return [...rental.rateSegments]
    .map((s) => normalizeSegment(s, rental.ratePeriod))
    .sort((a, b) => a.from.localeCompare(b.from));
}

/**
 * Os trechos gravados, normalizados e em ordem (sem nenhum, lista vazia).
 * `fallbackPeriod` só vale para trechos antigos sem periodicidade própria.
 */
export function normalizeSegments(raw: RateSegment[], fallbackPeriod: RatePeriod): RateSegment[] {
  return [...raw].map((s) => normalizeSegment(s, fallbackPeriod)).sort((a, b) => a.from.localeCompare(b.from));
}

/**
 * Valor e periodicidade VIGENTES no dia `todayKey` (yyyy-mm-dd, Brasília):
 * o último trecho que já começou (antes do 1º, vale o 1º). É o que o domínio
 * chama de `rental.rate`/`ratePeriod` — derivado na leitura, nunca uma cópia
 * que um job precisa manter em dia.
 */
export function currentRateOf(
  segments: RateSegment[],
  todayKey: string,
): { rate: number; ratePeriod: RatePeriod } {
  let current = segments[0];
  for (const seg of segments) if (seg.from <= todayKey) current = seg;
  return { rate: current.rate, ratePeriod: current.ratePeriod };
}

/** Trecho gravado antes da periodicidade/unidade própria (`debtSharePerWeek`). */
function normalizeSegment(
  s: RateSegment & { debtSharePerWeek?: number },
  fallbackPeriod: RatePeriod,
): RateSegment {
  return {
    from: s.from,
    rate: s.rate,
    ratePeriod: s.ratePeriod ?? fallbackPeriod,
    debtShare: s.debtShare ?? s.debtSharePerWeek ?? 0,
    debtSharePeriod: s.debtSharePeriod ?? "WEEKLY",
    ...(s.restart ? { restart: true } : {}),
  };
}

/** O trecho vigente no dia (antes do 1º trecho, vale o 1º). */
export function segmentOn(rental: Rental, day: Date): RateSegment {
  const key = dayKey(day);
  const segments = rateSegmentsOf(rental);
  let current = segments[0];
  for (const s of segments) {
    if (s.from <= key) current = s;
    else break;
  }
  return current;
}

/** Valor (no período do trecho) vigente no dia. */
export function rateOn(rental: Rental, day: Date): number {
  return segmentOn(rental, day).rate;
}

/** Periodicidade vigente no dia. */
export function periodOn(rental: Rental, day: Date): RatePeriod {
  return segmentOn(rental, day).ratePeriod;
}

/** A parcela de débito por SEMANA de um trecho, em qualquer unidade. */
export function weeklyDebtShare(s: RateSegment): number {
  return s.debtShare / WEEKS_PER[s.debtSharePeriod];
}

/**
 * Que fração do valor é débito: débito por semana ÷ valor por semana, nas
 * unidades que o operador escolheu. Aplicada a cada dia, mantém a parcela
 * proporcional (dia abonado ou que não cobra não abate nada).
 */
export function debtProportion(s: RateSegment): number {
  const ratePerWeek = s.rate / WEEKS_PER[s.ratePeriod];
  if (!(ratePerWeek > 0) || !(s.debtShare > 0)) return 0;
  return Math.min(1, weeklyDebtShare(s) / ratePerWeek);
}

// --- ciclos ----------------------------------------------------------------

/** O dia seguinte ao fim de um período começado em `start` (sem pular dias). */
function periodEndExclusive(start: Date, period: RatePeriod): Date {
  const d = utcDay(start);
  switch (period) {
    case "DAILY":
      return addDays(d, 1);
    case "WEEKLY":
      return addDays(d, 7);
    case "MONTHLY":
      return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()));
    case "YEARLY":
      return new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth(), d.getUTCDate()));
  }
}

/**
 * Primeiro trecho DEPOIS de `day` que corta o ciclo: periodicidade diferente,
 * ou um ciclo novo marcado (troca de vencimento).
 */
function nextPeriodChange(rental: Rental, day: Date, period: RatePeriod): Date | null {
  const key = dayKey(day);
  const next = rateSegmentsOf(rental).find(
    (s) => s.from > key && (s.ratePeriod !== period || s.restart),
  );
  return next ? new Date(`${next.from}T00:00:00Z`) : null;
}

/** Um dia dentro de um ciclo: quanto ele deve e quanto disso é débito. */
export interface CycleDay {
  date: Date;
  /** Devido no dia (0 = dia abonado ou dia de diária que não cobra). */
  accrual: number;
  /** Parte do devido que é parcela de débito. */
  debtShare: number;
  /** Dia abonado (qualquer periodicidade: no semanal/mensal sai a fração do dia). */
  waived: boolean;
  /** Dia de diária que a regra não cobra (ex.: domingo). */
  off: boolean;
}

export interface RentCycle {
  start: Date;
  end: Date;
  /** Quando a cobrança vence: o nominal, empurrado de domingo/feriado. */
  due: Date;
  /**
   * O vencimento pela conta do ciclo (fim no pós-pago, começo no pré-pago),
   * antes de empurrar. É ele que a cobrança guarda como "referente a" e de
   * onde o próximo ciclo segue contando.
   */
  nominalDue: Date;
  period: RatePeriod;
  /** Cortado por uma troca de periodicidade ou de vencimento (cobra proporcional). */
  partial: boolean;
  /** Cortado pelo fim do contrato (a data de fim da locação). */
  endsContract: boolean;
  amount: number;
  days: CycleDay[];
}

/**
 * O ciclo de aluguel que começa em `start`, no trecho vigente nele.
 *
 * - Diária: o ciclo é o dia; dia que não cobra ou abonado deve 0.
 * - Semana/mês/ano: os dias até o fim natural do período; cada dia deve o
 *   valor ÷ dias do ciclo (então o ciclo inteiro dá o valor exato, inclusive
 *   num mês de 28 ou 31 dias). Dia abonado deve 0 (ex.: devolveu o veículo cedo
 *   no último dia de uma locação mensal encerrada). Uma troca de PERIODICIDADE no meio corta o
 *   ciclo ali — o pedaço é cobrado proporcional.
 * - Vence no fim do ciclo (pós-pago) ou no começo (pré-pago). Fora da
 *   diária, vencimento em domingo ou feriado nacional vai para o próximo dia
 *   útil — só o vencimento: o ciclo (e o seguinte) não mudam. Na diária o
 *   vencimento é o próprio dia; empurrar encavalaria com a diária seguinte.
 */
export function rentCycleAt(
  rental: Rental,
  start: Date,
  timing: RentBillingTiming,
): RentCycle {
  const s = utcDay(start);
  const seg = segmentOn(rental, s);
  const period = seg.ratePeriod;
  const naturalEnd = addDays(periodEndExclusive(s, period), -1);
  const cut = period === "DAILY" ? null : nextPeriodChange(rental, s, period);
  let end = cut && addDays(cut, -1) < naturalEnd ? addDays(cut, -1) : naturalEnd;
  // O fim do contrato também corta: a última semana/mês sai proporcional aos
  // dias até o fim, e vence no fim (pós-pago). Ciclo que começa depois do fim
  // não é cortado aqui — quem anda pela série para antes (rentCyclesFrom).
  const contractEnd = contractEndOf(rental);
  if (contractEnd && contractEnd >= s && contractEnd < end) end = contractEnd;
  const length = Math.round((naturalEnd.getTime() - s.getTime()) / DAY_MS) + 1;

  const waived = new Set(rental.billingWaivedDays.map((w) => w.date));
  const days: CycleDay[] = [];
  for (let d = s; d <= end; d = addDays(d, 1)) {
    const daySeg = segmentOn(rental, d);
    if (period === "DAILY") {
      const isWaived = waived.has(dayKey(d));
      const isOff = !isWaived && rental.billingSkipWeekdays.includes(d.getUTCDay());
      const accrual = isWaived || isOff ? 0 : daySeg.rate;
      days.push({
        date: d,
        accrual,
        debtShare: accrual * debtProportion(daySeg),
        waived: isWaived,
        off: isOff,
      });
    } else {
      const isWaived = waived.has(dayKey(d));
      const accrual = isWaived ? 0 : daySeg.rate / length;
      days.push({
        date: d,
        accrual,
        debtShare: accrual * debtProportion(daySeg),
        waived: isWaived,
        off: false,
      });
    }
  }

  const amount = Math.round(days.reduce((sum, d) => sum + d.accrual, 0) * 100) / 100;
  const nominalDue = timing === "CYCLE_START" ? s : end;
  return {
    start: s,
    end,
    due: period === "DAILY" ? nominalDue : dueDayFor(nominalDue),
    nominalDue,
    period,
    partial: end < naturalEnd,
    endsContract: contractEnd != null && end.getTime() === contractEnd.getTime(),
    amount,
    days,
  };
}

/**
 * O último dia do contrato (a data de fim da locação, dia de calendário), ou
 * null quando ela é em aberto. Valor que a série de aluguel não ultrapassa.
 */
export function contractEndOf(rental: Pick<Rental, "endDate">): Date | null {
  return rental.endDate ? utcDay(new Date(rental.endDate)) : null;
}

/**
 * Ciclos consecutivos a partir de `start` (o próximo começa no dia seguinte ao
 * fim). Para no fim do contrato: nenhum ciclo começa depois da data de fim.
 */
export function* rentCyclesFrom(
  rental: Rental,
  start: Date,
  timing: RentBillingTiming,
  maxSteps = 4000,
): Generator<RentCycle> {
  let s = utcDay(start);
  const contractEnd = contractEndOf(rental);
  for (let i = 0; i < maxSteps; i += 1) {
    if (contractEnd && s > contractEnd) return;
    const cycle = rentCycleAt(rental, s, timing);
    yield cycle;
    s = addDays(cycle.end, 1);
  }
}

/** O ciclo já é devido hoje? Pós-pago: venceu (hoje inclusive). Pré-pago: começou. */
export function isCycleDue(cycle: RentCycle, today: Date): boolean {
  return cycle.due.getTime() <= utcDay(today).getTime();
}

/** A última cobrança de aluguel: vencimento e valor original. */
export interface LastRentCharge {
  /** O vencimento NOMINAL do ciclo ("referente a" quando houver, senão o vencimento). */
  dueDate: Date;
  amount: number;
}

/**
 * Até que dia uma cobrança de aluguel já cobriu. Pós-pago: o ciclo que TERMINA
 * no vencimento. Pré-pago: o que COMEÇA nele — pelo que ela de fato cobrou: se
 * saiu no valor cheio, cobriu o período inteiro (mesmo que depois alguém tenha
 * cadastrado uma troca no meio — recobrar esses dias seria cobrar duas vezes);
 * se saiu proporcional, cobriu só até a troca. O dia seguinte é o primeiro
 * ainda não cobrado — é dali que a série continua.
 */
export function coverageEnd(
  rental: Rental,
  last: LastRentCharge,
  timing: RentBillingTiming,
): Date {
  const d = utcDay(last.dueDate);
  if (timing === "CYCLE_END") return d;
  const seg = segmentOn(rental, d);
  if (seg.ratePeriod === "DAILY") return d;
  const naturalEnd = addDays(periodEndExclusive(d, seg.ratePeriod), -1);
  if (last.amount >= seg.rate - 0.01) return naturalEnd;
  // Proporcional: cobriu os dias que o valor dela paga, do começo do ciclo —
  // não o ciclo de HOJE, que pode ter mudado depois (o fim do contrato
  // estendido descorta a última semana: ela segue cobrindo só até o fim velho).
  const cycle = rentCycleAt(rental, d, timing);
  if (cycle.amount <= last.amount + 0.01) return cycle.end;
  let sum = 0;
  for (const day of cycle.days) {
    sum += day.accrual;
    if (sum >= last.amount - 0.01) return day.date;
  }
  return cycle.end;
}

/** O primeiro dia ainda não cobrado, dada a última cobrança de aluguel. */
export function firstUncoveredDay(
  rental: Rental,
  last: LastRentCharge | null,
  today: Date,
): Date {
  if (!last) return utcDay(today);
  return addDays(coverageEnd(rental, last, rental.rentBillingTiming), 1);
}

/** O dia, em yyyy-mm-dd. */
export function isoDay(d: Date): string {
  return dayKey(d);
}

/**
 * O primeiro dia que o aluguel conta. Pré-pago e diária: o próprio dia da
 * retirada. Pós-pago semanal/mensal: o DIA SEGUINTE (regra do dono,
 * 2026-11-15): retirou na sexta 13, o primeiro ciclo fecha na sexta 20 —
 * 13→20 é uma semana, não 8 dias. Sem isso a 1ª cobrança saía "8 dias" e o
 * ciclo vencia na quinta.
 */
export function rentCountStartOf(rental: Rental): Date {
  const start = billingStartOf(rental);
  const day = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  if (rental.rentBillingTiming !== "CYCLE_END") return day;
  if (segmentOn(rental, day).ratePeriod === "DAILY") return day;
  return new Date(day.getTime() + 86_400_000);
}
