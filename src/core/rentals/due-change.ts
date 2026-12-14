import type { RatePeriod } from "../vehicles/vehicle.entity";
import { ValidationError } from "../shared/errors";
import type { Rental } from "./rental.entity";
import {
  firstUncoveredDay,
  isoDay,
  rateSegmentsOf,
  rentCountStartOf,
  rentCyclesFrom,
  segmentOn,
  type LastRentCharge,
  type RateSegment,
  type RentCycle,
} from "./rate-segments";
import { rentChargeIssueDate } from "./rent-schedule";

/**
 * Troca de vencimento: o cliente passa a pagar em outro dia (semanal de
 * segunda para quinta, mensal do dia 10 para o 5) e/ou em outro ciclo
 * (semanal ↔ mensal ↔ diária). Vira UM trecho novo na linha do tempo, marcado
 * como começo de ciclo — a cobrança automática, o extrato e a conciliação
 * seguem as mesmas regras de sempre a partir dele.
 *
 * Regras:
 * - **O passado não se move.** O trecho começa no primeiro dia ainda não
 *   cobrado, nunca antes de hoje: nenhuma cobrança emitida é refeita (uma
 *   vencida segue com multa/juros) e nenhum ciclo fechado do extrato muda.
 * - **Período quebrado = cobrança própria**, proporcional pelo valor por dia
 *   do ciclo velho (a mesma conta da troca de periodicidade). Na diária não
 *   há período quebrado: as diárias seguem até a véspera.
 * - O período quebrado nunca vence no passado (no pós-pago ele vence na
 *   véspera do ciclo novo, então o ciclo novo começa amanhã ou depois).
 * - **Sem nenhuma cobrança de aluguel ainda**, o primeiro dia não cobrado é o
 *   início da contagem (não hoje: senão os dias desde a retirada sumiam). E,
 *   como não há passado cobrado para mexer, o ciclo novo pode começar ali
 *   mesmo, desde que nada dele vença no passado (14/12/2026, LOC-ELEDGQ6M:
 *   mensal desde 08/12 virando semanal de segunda = a semana 08–14 vence hoje).
 */
export interface DueChangeInput {
  ratePeriod: RatePeriod;
  /** Semanal: o dia da semana do vencimento (0 = domingo … 6 = sábado). */
  weekday?: number | null;
  /** Mensal: o dia do mês do vencimento. */
  monthDay?: number | null;
  /** Valor no ciclo novo (no período de `ratePeriod`). */
  rate: number;
  /**
   * yyyy-mm-dd: não antes deste dia (o cliente pediu "a partir de dezembro").
   * Sem ele, vale o quanto antes. Nunca antecipa o que as regras não deixam.
   */
  notBefore?: string | null;
}

export interface DueChangeCycle {
  start: string;
  end: string;
  due: string;
  amount: number;
}

export interface DueChangePlan {
  /** O primeiro dia ainda não cobrado (de onde a conta parte). */
  since: string;
  /** Onde o trecho novo começa (o 1º dia do ciclo novo). */
  from: string;
  segment: RateSegment;
  /** O pedaço do ciclo velho até a troca (null = não há). */
  bridge: DueChangeCycle | null;
  /** O 1º ciclo já no vencimento novo. */
  first: DueChangeCycle;
  /** Ciclos velhos inteiros, já vencidos e sem cobrança, antes da troca. */
  uncharged: number;
}

/** Maior dia do mês aceito: o ciclo mensal anda pelo dia do mês, e 29–31 não existe todo mês. */
export function maxMonthDay(timing: Rental["rentBillingTiming"]): number {
  // Pós-pago vence no fim do ciclo: o ciclo começa no dia seguinte (até 28).
  return timing === "CYCLE_END" ? 27 : 28;
}

const DAY_MS = 86_400_000;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);
const utcDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

const toCycle = (c: RentCycle): DueChangeCycle => ({
  start: isoDay(c.start),
  end: isoDay(c.end),
  due: isoDay(c.due),
  amount: c.amount,
});

/** O 1º dia, a partir de `base`, em que um ciclo novo começa no vencimento pedido. */
function cycleStartFrom(
  base: Date,
  input: DueChangeInput,
  timing: Rental["rentBillingTiming"],
): Date {
  if (input.ratePeriod === "DAILY") return base;
  // Pré-pago vence no começo do ciclo; pós-pago, no fim — o ciclo começa no
  // dia seguinte ao vencimento.
  const shift = timing === "CYCLE_END" ? 1 : 0;
  if (input.ratePeriod === "WEEKLY") {
    const startWeekday = ((input.weekday ?? 0) + shift) % 7;
    return addDays(base, (startWeekday - base.getUTCDay() + 7) % 7);
  }
  const startDay = (input.monthDay ?? 1) + shift;
  let d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), startDay));
  if (d < base) {
    d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, startDay));
  }
  return d;
}

function validate(input: DueChangeInput, timing: Rental["rentBillingTiming"]) {
  if (!["DAILY", "WEEKLY", "MONTHLY"].includes(input.ratePeriod)) {
    throw new ValidationError("Dados inválidos", { ratePeriod: "Escolha o ciclo" });
  }
  if (!(input.rate > 0)) {
    throw new ValidationError("Dados inválidos", { rate: "Informe o valor" });
  }
  if (
    input.notBefore &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(input.notBefore) || Number.isNaN(Date.parse(input.notBefore)))
  ) {
    throw new ValidationError("Dados inválidos", { notBefore: "Data inválida" });
  }
  if (
    input.ratePeriod === "WEEKLY" &&
    !(Number.isInteger(input.weekday) && input.weekday! >= 0 && input.weekday! <= 6)
  ) {
    throw new ValidationError("Dados inválidos", { weekday: "Escolha o dia da semana" });
  }
  // Domingo não vence: o vencimento iria para segunda de qualquer jeito.
  if (input.ratePeriod === "WEEKLY" && input.weekday === 0) {
    throw new ValidationError("Dados inválidos", {
      weekday: "Domingo não vence: escolha de segunda a sábado",
    });
  }
  const max = maxMonthDay(timing);
  if (
    input.ratePeriod === "MONTHLY" &&
    !(Number.isInteger(input.monthDay) && input.monthDay! >= 1 && input.monthDay! <= max)
  ) {
    throw new ValidationError("Dados inválidos", {
      monthDay: `Escolha um dia de 1 a ${max}`,
    });
  }
}

export function dueChangePlan(
  rental: Rental,
  last: LastRentCharge | null,
  today: Date,
  input: DueChangeInput,
): DueChangePlan {
  const timing = rental.rentBillingTiming;
  validate(input, timing);
  const todayDay = utcDay(today);
  const countStart = utcDay(rentCountStartOf(rental));
  // Sem cobrança nenhuma, nada foi cobrado desde o início da contagem. A
  // diária segue como sempre foi (as diárias passadas não se emitem aqui).
  const fresh = !last && segmentOn(rental, countStart).ratePeriod !== "DAILY";
  const firstUncovered = fresh ? countStart : firstUncoveredDay(rental, last, todayDay);
  const current = segmentOn(rental, firstUncovered);
  const fromDaily = current.ratePeriod === "DAILY";
  const wanted = input.notBefore ? new Date(`${input.notBefore}T00:00:00Z`) : null;
  const segments = rateSegmentsOf(rental);
  const lastSegment = segments[segments.length - 1];

  const planFrom = (start: Date) => {
    const from = isoDay(start);
    const segment: RateSegment = {
      from,
      rate: input.rate,
      ratePeriod: input.ratePeriod,
      debtShare: current.debtShare,
      debtSharePeriod: current.debtSharePeriod,
      restart: true,
    };
    // A mesma conta que a cobrança automática fará, com o trecho já no lugar.
    const planned: Rental = { ...rental, rateSegments: [...segments, segment] };
    let bridge: DueChangePlan["bridge"] = null;
    let uncharged = 0;
    if (!fromDaily && start > firstUncovered) {
      for (const cycle of rentCyclesFrom(planned, firstUncovered, timing, 400)) {
        if (cycle.start >= start) break;
        if (cycle.partial) bridge = toCycle(cycle);
        else if (cycle.due < todayDay) uncharged += 1;
      }
    }
    const [first] = rentCyclesFrom(planned, start, timing, 1);
    return { from, segment, bridge, first: toCycle(first), uncharged };
  };

  let plan: ReturnType<typeof planFrom> | null = null;
  if (fresh) {
    // Nada cobrado: o ciclo novo começa no 1º dia possível desde o início da
    // contagem, se nada vencer no passado (nem o pedaço quebrado, nem ciclo).
    const base = wanted && wanted > firstUncovered ? wanted : firstUncovered;
    const candidate = planFrom(cycleStartFrom(base, input, timing));
    const day = isoDay(todayDay);
    if (
      candidate.from > lastSegment.from &&
      candidate.uncharged === 0 &&
      (!candidate.bridge || candidate.bridge.due >= day) &&
      candidate.first.due >= day
    ) {
      plan = candidate;
    }
  }
  if (!plan) {
    // Nunca antes de hoje nem do que já foi cobrado. No pós-pago, o pedaço
    // velho vence na véspera do ciclo novo: ele começa amanhã, no mínimo.
    const minStart =
      timing === "CYCLE_END" && !fromDaily ? addDays(todayDay, 1) : todayDay;
    let base = firstUncovered > minStart ? firstUncovered : minStart;
    if (wanted && wanted > base) base = wanted;
    const start = cycleStartFrom(base, input, timing);
    if (isoDay(start) <= lastSegment.from) {
      throw new ValidationError(
        `Há um valor marcado para ${lastSegment.from.split("-").reverse().join("/")}: desfaça-o antes de trocar o vencimento`,
      );
    }
    plan = planFrom(start);
  }

  // Sem pedaço quebrado, no mesmo ciclo e valor: as datas seriam as mesmas.
  if (!plan.bridge && current.ratePeriod === input.ratePeriod && current.rate === input.rate) {
    throw new ValidationError("Nada muda: a locação já vence assim");
  }

  return { since: isoDay(firstUncovered), ...plan };
}

/**
 * Locação SEM cobrança de aluguel: o que a cobrança automática emite logo
 * depois da troca — os ciclos velhos que ficaram sem cobrar, o pedaço quebrado
 * e o 1º ciclo novo, se ele já estiver na antecedência de sempre. Com cobrança
 * anterior, quem decide é `plannedRentCharges` (a série segue dela).
 * `rental` já com o trecho novo.
 */
export function dueChangeFirstCharges(
  rental: Rental,
  plan: DueChangePlan,
  today: Date,
  max = 10,
): RentCycle[] {
  const todayDay = utcDay(today);
  const since = new Date(`${plan.since}T00:00:00Z`);
  const out: RentCycle[] = [];
  for (const cycle of rentCyclesFrom(rental, since, rental.rentBillingTiming, 400)) {
    if (out.length >= max) break;
    if (cycle.amount <= 0) continue;
    if (isoDay(cycle.start) < plan.from) {
      out.push(cycle);
      continue;
    }
    if (rentChargeIssueDate(cycle.period, cycle.due) <= todayDay) out.push(cycle);
    break;
  }
  return out;
}
