import type { Rental, WaivedDay } from "./rental.entity";
import { billingStartOf } from "./rental.entity";
import {
  contractEndOf,
  coverageEnd,
  periodOn,
  rentCycleAt,
  rentCyclesFrom,
  type LastRentCharge,
  type RentCycle,
} from "./rate-segments";
import { calendarPartsInBrasilia } from "../shared/date";

/** Strip a date to its UTC calendar day (00:00 UTC). */
function utcDay(d: Date): Date {
  const x = new Date(d);
  return new Date(
    Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()),
  );
}

/**
 * "Hoje" para o agendamento: o dia de calendário em BRASÍLIA, devolvido como
 * data UTC (é assim que vencimento é guardado). O servidor roda em UTC, então
 * ler o dia dele faria a locadora virar o dia às 21h — e uma locação DIÁRIA
 * emitiria a cobrança de amanhã ainda hoje à noite.
 */
function today(now: Date): Date {
  const { year, month, day } = calendarPartsInBrasilia(now);
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Os dias em que a DIÁRIA não cobra: dias da semana (ex.: domingo) e dias
 * específicos abonados (ex.: descontados por uma manutenção).
 */
export interface NonBillingDays {
  weekdays: readonly number[];
  /** yyyy-mm-dd */
  dates: readonly string[];
}

const NO_SKIP: NonBillingDays = { weekdays: [], dates: [] };

/** Os dias sem cobrança configurados na locação. */
export function nonBillingDaysOf(rental: Rental): NonBillingDays {
  return {
    weekdays: rental.billingSkipWeekdays,
    dates: rental.billingWaivedDays.map((d) => d.date),
  };
}

/** Teto de dias varridos ao abonar os dias da semana que não cobram. */
const MAX_WAIVE_SCAN_DAYS = 3660;

/**
 * Os dias da semana que não cobram (ex.: domingo), do início da locação até
 * `through`, que ainda não viraram dia abonado. Na diária o domingo não é
 * pulado em silêncio: vira ABONO registrado, que aparece na linha do tempo e
 * no extrato, e congela o passado — mudar a regra depois não reescreve os
 * domingos que já foram. `reasonFor` dá o motivo (o rótulo PT mora na borda).
 */
export function skippedWeekdaysToWaive(
  rental: Rental,
  through: Date,
  reasonFor: (weekday: number) => string,
): WaivedDay[] {
  if (!rental.billingSkipWeekdays.length) return [];
  const start = billingStartOf(rental);
  let d = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
  );
  const end =
    rental.endDate && new Date(rental.endDate) < through
      ? new Date(rental.endDate)
      : through;
  const already = new Set(rental.billingWaivedDays.map((w) => w.date));
  const out: WaivedDay[] = [];
  for (let i = 0; d <= end && i < MAX_WAIVE_SCAN_DAYS; i += 1) {
    const key = d.toISOString().slice(0, 10);
    const weekday = d.getUTCDay();
    // Só em dia de DIÁRIA: semanal/mensal não tem "dia que não cobra".
    if (
      rental.billingSkipWeekdays.includes(weekday) &&
      !already.has(key) &&
      periodOn(rental, d) === "DAILY"
    ) {
      out.push({ date: key, reason: reasonFor(weekday), auto: true });
    }
    d = new Date(d.getTime() + 86_400_000);
  }
  return out;
}

/** O dia (data de calendário UTC) não é cobrado na diária. */
export function isNonBillingDay(d: Date, skip: NonBillingDays): boolean {
  return (
    skip.weekdays.includes(d.getUTCDay()) ||
    skip.dates.includes(d.toISOString().slice(0, 10))
  );
}

/** Teto da busca pelo próximo dia que cobra — só impede laço eterno. */
const MAX_SKIPPED_DAYS = 366;

/**
 * Empurra uma data de DIÁRIA para o próximo dia que cobra. Nas outras
 * periodicidades, a âncora é o contrato e nada é pulado. Pular os sete dias
 * da semana é barrado no serviço.
 */
function skipNonBillingDays(
  date: Date,
  ratePeriod: string,
  skip: NonBillingDays,
): Date {
  if (ratePeriod !== "DAILY") return date;
  const d = new Date(date);
  for (let i = 0; i < MAX_SKIPPED_DAYS && isNonBillingDay(d, skip); i += 1) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d;
}

/**
 * Next rent due date on/after `from`, per the contract periodicity and anchor
 * (weekly → paymentWeekday, else the day/month of the start date). The
 * prepaid/postpaid timing is documented on the rental and surfaced to the user
 * at enable time; the anchored date is the same either way once running.
 * Returns a UTC calendar date, or null if the periodicity is unknown.
 */
export function nextRentDueDate(rental: Rental, from: Date): Date | null {
  const f = today(from);
  const start = utcDay(rental.startDate);

  switch (rental.ratePeriod) {
    case "DAILY":
      return skipNonBillingDays(f, "DAILY", nonBillingDaysOf(rental));

    case "WEEKLY": {
      const weekday = rental.paymentWeekday ?? start.getUTCDay();
      const d = new Date(f);
      d.setUTCDate(d.getUTCDate() + ((weekday - d.getUTCDay() + 7) % 7));
      return d;
    }

    case "MONTHLY": {
      const day = start.getUTCDate();
      let d = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), day));
      if (d < f) d = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, day));
      return d;
    }

    case "YEARLY": {
      const day = start.getUTCDate();
      const month = start.getUTCMonth();
      let d = new Date(Date.UTC(f.getUTCFullYear(), month, day));
      if (d < f) d = new Date(Date.UTC(f.getUTCFullYear() + 1, month, day));
      return d;
    }

    default:
      return null;
  }
}

/**
 * Advance a date by one rent cycle, per the contract periodicity (UTC). Na
 * diária, cai no próximo dia que cobra (`skip`).
 */
export function addRentPeriod(
  date: Date,
  ratePeriod: string,
  skip: NonBillingDays = NO_SKIP,
): Date {
  const d = utcDay(date);
  switch (ratePeriod) {
    case "DAILY":
      d.setUTCDate(d.getUTCDate() + 1);
      break;
    case "WEEKLY":
      d.setUTCDate(d.getUTCDate() + 7);
      break;
    case "MONTHLY":
      d.setUTCMonth(d.getUTCMonth() + 1);
      break;
    case "YEARLY":
      d.setUTCFullYear(d.getUTCFullYear() + 1);
      break;
  }
  return skipNonBillingDays(d, ratePeriod, skip);
}

/**
 * Duração do ciclo em dias (aproximada para mês/ano — serve só para limitar a
 * antecedência, não para calcular vencimento).
 */
function cycleDays(ratePeriod: string): number {
  switch (ratePeriod) {
    case "DAILY":
      return 1;
    case "WEEKLY":
      return 7;
    case "MONTHLY":
      return 28;
    case "YEARLY":
      return 365;
    default:
      return 1;
  }
}

/**
 * Com quantos dias de antecedência a cobrança de aluguel sai, por
 * periodicidade (decisão do dono em 09/12/2026): a diária no próprio dia, a
 * semanal 3 dias antes e a mensal 10 dias antes. Fica sempre dentro de um
 * ciclo (ver `plannedRentCharges`).
 */
export function rentLeadDays(ratePeriod: string): number {
  switch (ratePeriod) {
    case "DAILY":
      return 0;
    case "WEEKLY":
      return 3;
    default:
      return 10;
  }
}

/** A antecedência efetiva: a da periodicidade, nunca mais que um ciclo. */
function effectiveLeadDays(ratePeriod: string): number {
  return Math.max(0, Math.min(rentLeadDays(ratePeriod), cycleDays(ratePeriod) - 1));
}

/**
 * O dia em que a automação emite uma cobrança que vence em `due` (yyyy-mm-dd
 * na resposta): `due` menos a antecedência da periodicidade.
 */
export function rentChargeIssueDate(ratePeriod: string, due: Date): Date {
  const issue = utcDay(due);
  issue.setUTCDate(issue.getUTCDate() - effectiveLeadDays(ratePeriod));
  return issue;
}

/**
 * A 1ª cobrança que ficou para "perto do vencimento" já deve sair? Sai no dia
 * da antecedência (ou depois, se o servidor ficou fora do ar).
 */
export function isPendingFirstChargeDue(ratePeriod: string, due: Date, now: Date): boolean {
  return rentChargeIssueDate(ratePeriod, due).getTime() <= today(now).getTime();
}

/** Limite de iterações do planejador — série muito antiga não vira laço longo. */
const MAX_SCHEDULE_STEPS = 400;

/**
 * Os ciclos de aluguel que DEVEM estar cobrados agora — a regra da cobrança
 * automática, isolada do gateway. A série continua do PRIMEIRO DIA AINDA NÃO
 * COBERTO pela última cobrança (pós-pago cobre o ciclo que termina no
 * vencimento; pré-pago, o que começa nele), no valor e na periodicidade
 * vigentes em cada ciclo. Decisões:
 *
 * 1. **Antecedência por periodicidade, limitada a UM CICLO** (`rentLeadDays`:
 *    diária no dia, semanal 3 dias antes, mensal 10 dias antes). A janela
 *    adianta a cobrança sem virar lote: sai uma de cada vez.
 * 2. **Série ATRASADA sempre anda**: se o próximo ciclo já venceu, ele sai
 *    mesmo além da janela. Sem nenhuma cobrança ainda, a primeira sai de
 *    qualquer jeito (início da série).
 * 3. **Nada retroativo em série normal**: parada maior que a janela não vira
 *    lote de cobranças vencidas — o staff decide. EXCEÇÃO: a **troca de
 *    periodicidade**. Mensal → diária com o mês em curso não cobrado tem que
 *    cobrar todas as diárias desde a última cobrança; mensal → semanal encaixa
 *    as semanas. Esses ciclos (e o pedaço proporcional do ciclo velho cortado
 *    pela troca) saem mesmo vencidos. Diária → semanal/mensal começa no dia
 *    seguinte ao último cobrado, então vence uma semana/um mês depois.
 */
export function plannedRentCharges(input: {
  rental: Rental;
  /** A última cobrança de aluguel (vencimento + valor original). */
  last: LastRentCharge | null;
  now: Date;
  max: number;
  /**
   * Renovação depois do fim: os ciclos entre o fim velho e hoje são devidos e
   * saem mesmo vencidos (a cobrança parou porque o contrato tinha acabado, não
   * porque o serviço ficou fora do ar).
   */
  catchUp?: boolean;
}): { cycles: RentCycle[]; skippedPast: number } {
  const { rental, last, now, max } = input;
  const todayDate = today(now);
  const timing = rental.rentBillingTiming;

  // Sem cobrança nenhuma: o começo da série, ancorado como sempre foi (dia da
  // semana combinado, dia do mês do início).
  if (!last) {
    const due = nextRentDueDate(rental, now);
    if (!due) return { cycles: [], skippedPast: 0 };
    // Contrato já acabado: nada a começar.
    const contractEnd = contractEndOf(rental);
    if (contractEnd && due > contractEnd) return { cycles: [], skippedPast: 0 };
    // Começa no vencimento: o pré-pago dá o vencimento nominal = `due` (e o
    // empurrado de domingo/feriado, fora da diária).
    const first = rentCycleAt(rental, due, "CYCLE_START");
    return { cycles: first.amount > 0 ? [first] : [], skippedPast: 0 };
  }

  const lastPeriod = periodOn(rental, last.dueDate);
  const start = new Date(coverageEnd(rental, last, timing).getTime() + 86_400_000);

  const cycles: RentCycle[] = [];
  let skippedPast = 0;
  let behind: boolean | null = null;
  let crossed = input.catchUp === true;
  let step = 0;
  for (const cycle of rentCyclesFrom(rental, start, timing)) {
    if (step++ >= MAX_SCHEDULE_STEPS || cycles.length >= max) break;
    // Troca de periodicidade (ou o pedaço do ciclo velho cortado por ela): a
    // partir daqui o acerto retroativo é permitido.
    if (cycle.partial || cycle.period !== lastPeriod) crossed = true;
    if (cycle.amount <= 0) continue; // diária: dia que não cobra / abonado
    if (behind === null) behind = cycle.due.getTime() <= todayDate.getTime();

    if (cycle.due.getTime() < todayDate.getTime()) {
      if (crossed) cycles.push(cycle);
      else skippedPast += 1;
      continue;
    }
    const withinHorizon = rentChargeIssueDate(cycle.period, cycle.due).getTime() <= todayDate.getTime();
    const firstOfLapsedSeries = cycles.length === 0 && behind === true;
    if (!withinHorizon && !firstOfLapsedSeries) break;
    cycles.push(cycle);
  }

  return { cycles, skippedPast };
}
