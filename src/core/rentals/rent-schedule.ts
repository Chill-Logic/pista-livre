import type { Rental, WaivedDay } from "./rental.entity";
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
  if (rental.ratePeriod !== "DAILY" || !rental.billingSkipWeekdays.length) {
    return [];
  }
  const start = new Date(rental.startDate);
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
    if (rental.billingSkipWeekdays.includes(weekday) && !already.has(key)) {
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

/** Limite de iterações do planejador — série muito antiga não vira laço longo. */
const MAX_SCHEDULE_STEPS = 400;

/**
 * Datas de vencimento que DEVEM existir agora, da âncora até o fim do horizonte.
 *
 * É a regra da cobrança automática isolada do gateway. Três decisões moram aqui:
 *
 * 1. **Horizonte em dias, limitado a UM CICLO.** A janela em dias dá antecedência
 *    (a cobrança sai alguns dias antes de vencer) sem virar lote: ela nunca
 *    passa de um ciclo, então sai **uma cobrança de cada vez** em qualquer
 *    periodicidade. Sem esse teto, uma locação DIÁRIA com janela de 3 dias
 *    emitia 4 pix de uma vez no momento em que a automação era ligada — o
 *    locatário abria o portal e via uma pilha de cobranças em aberto.
 * 2. **Série ATRASADA sempre anda**, mesmo que a próxima caia além do horizonte
 *    — senão uma série que ficou para trás travava de vez. Atrasada é a PRÓXIMA
 *    cobrança já ser devida (vence hoje ou antes). Enquanto ela está no futuro,
 *    a série está em dia e só a janela decide quando emitir: adiantar ali seria
 *    cobrar um ciclo que ainda nem aconteceu (o padrão é pós-pago). Sem nenhuma
 *    cobrança ainda, a primeira sai de qualquer jeito — é o começo da série.
 * 3. **Nada no passado.** Se o serviço ficou fora do ar, o aluguel daqueles dias
 *    é devido, mas emitir cobranças retroativas em lote — já vencidas, com multa
 *    e juros automáticos — é decisão de negócio, não de job. A janela já absorve
 *    parada de até `horizonDays` sem perder nada; parada maior que isso o staff
 *    resolve na mão. O retorno diz quantas datas ficaram para trás.
 */
export function plannedRentDueDates(input: {
  rental: Rental;
  lastDue: Date | null;
  now: Date;
  horizonDays: number;
  max: number;
}): { dates: Date[]; skippedPast: number } {
  const { rental, lastDue, now, horizonDays, max } = input;
  const todayDate = today(now);
  // A antecedência nunca ultrapassa um ciclo: em diária isso zera a janela (só
  // a do dia), em semanal/mensal não muda nada (o ciclo é bem maior que ela).
  const effectiveHorizon = Math.min(horizonDays, cycleDays(rental.ratePeriod) - 1);
  const horizon = today(now);
  horizon.setUTCDate(horizon.getUTCDate() + Math.max(0, effectiveHorizon));

  const skip = nonBillingDaysOf(rental);
  let due = lastDue
    ? addRentPeriod(lastDue, rental.ratePeriod, skip)
    : nextRentDueDate(rental, now);

  // Atrasada = a PRÓXIMA cobrança já deveria existir (vence hoje ou antes), não
  // "a anterior ficou para trás" — numa mensal a anterior sempre está no
  // passado, e olhar para ela emitia a do mês seguinte 26 dias antes da hora.
  // Sem nenhuma cobrança ainda, a primeira sai de qualquer jeito (início da série).
  const behind =
    !lastDue || (due != null && due.getTime() <= todayDate.getTime());

  const dates: Date[] = [];
  let skippedPast = 0;
  for (let step = 0; step < MAX_SCHEDULE_STEPS; step += 1) {
    if (!due || dates.length >= max) break;

    if (due.getTime() < todayDate.getTime()) {
      skippedPast += 1;
    } else {
      const withinHorizon = due.getTime() <= horizon.getTime();
      const firstOfLapsedSeries = dates.length === 0 && behind;
      if (!withinHorizon && !firstOfLapsedSeries) break;
      dates.push(due);
    }

    const next = addRentPeriod(due, rental.ratePeriod, skip);
    // Periodicidade desconhecida não avança a data — sem esta guarda, laço eterno.
    if (next.getTime() <= due.getTime()) break;
    due = next;
  }

  return { dates, skippedPast };
}
