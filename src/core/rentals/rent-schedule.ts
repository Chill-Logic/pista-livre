import type { Rental } from "./rental.entity";

/** Strip a date to its UTC calendar day (00:00 UTC). */
function utcDay(d: Date): Date {
  const x = new Date(d);
  return new Date(
    Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()),
  );
}

/**
 * Next rent due date on/after `from`, per the contract periodicity and anchor
 * (weekly → paymentWeekday, else the day/month of the start date). The
 * prepaid/postpaid timing is documented on the rental and surfaced to the user
 * at enable time; the anchored date is the same either way once running.
 * Returns a UTC calendar date, or null if the periodicity is unknown.
 */
export function nextRentDueDate(rental: Rental, from: Date): Date | null {
  const f = utcDay(from);
  const start = utcDay(rental.startDate);

  switch (rental.ratePeriod) {
    case "DAILY":
      return f;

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

/** Advance a date by one rent cycle, per the contract periodicity (UTC). */
export function addRentPeriod(date: Date, ratePeriod: string): Date {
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
  return d;
}

/** Limite de iterações do planejador — série muito antiga não vira laço longo. */
const MAX_SCHEDULE_STEPS = 400;

/**
 * Datas de vencimento que DEVEM existir agora, da âncora até o fim do horizonte.
 *
 * É a regra da cobrança automática isolada do gateway. Três decisões moram aqui:
 *
 * 1. **Horizonte em dias** (e não "N cobranças") se adapta à periodicidade: em
 *    diária devolve os próximos dias (o cliente vê tudo em aberto e paga quando
 *    tem dinheiro no bolso); em semanal/mensal, uma de cada vez.
 * 2. **Sempre pelo menos uma à frente** quando a série está vencida — é o
 *    comportamento de sempre, e sem isso o semanal/mensal perderia antecedência
 *    (a próxima só apareceria a 3 dias do vencimento).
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
  const today = utcDay(now);
  const horizon = utcDay(now);
  horizon.setUTCDate(horizon.getUTCDate() + horizonDays);

  // Série vencida (ou ainda sem nenhuma cobrança) = a próxima é devida agora,
  // mesmo que caia além do horizonte.
  const lapsed = !lastDue || today.getTime() >= utcDay(lastDue).getTime();

  let due = lastDue
    ? addRentPeriod(lastDue, rental.ratePeriod)
    : nextRentDueDate(rental, now);

  const dates: Date[] = [];
  let skippedPast = 0;
  for (let step = 0; step < MAX_SCHEDULE_STEPS; step += 1) {
    if (!due || dates.length >= max) break;

    if (due.getTime() < today.getTime()) {
      skippedPast += 1;
    } else {
      const withinHorizon = due.getTime() <= horizon.getTime();
      const firstOfLapsedSeries = dates.length === 0 && lapsed;
      if (!withinHorizon && !firstOfLapsedSeries) break;
      dates.push(due);
    }

    const next = addRentPeriod(due, rental.ratePeriod);
    // Periodicidade desconhecida não avança a data — sem esta guarda, laço eterno.
    if (next.getTime() <= due.getTime()) break;
    due = next;
  }

  return { dates, skippedPast };
}
