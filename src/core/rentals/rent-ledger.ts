import type { Payment } from "../payments/payment.entity";
import type { RatePeriod } from "../vehicles/vehicle.entity";
import {
  isCycleDue,
  rentCountStartOf,
  periodOn,
  rentCyclesFrom,
  type CycleDay,
} from "./rate-segments";
import type { Rental } from "./rental.entity";

const DAY_MS = 86_400_000;

/**
 * Locação cancelada ou desistida não gera aluguel: quando é substituída
 * (reemitida), os débitos dela vão para a nova — contar aqui seria cobrar
 * duas vezes. Sem razão de dias, o acerto, o extrato e os débitos ficam vazios.
 */
export const RENT_VOID_STATUSES: readonly Rental["status"][] = ["CANCELLED", "WITHDRAWN"];
export const isRentVoid = (rental: Pick<Rental, "status">) =>
  RENT_VOID_STATUSES.includes(rental.status);
const utcDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);

/** Teto de ciclos percorridos — locação muito antiga não vira laço longo. */
const MAX_CYCLES = 4000;

/** Um dia da conta, com o ciclo a que pertence. */
export interface LedgerDay extends CycleDay {
  period: RatePeriod;
  /** O ciclo a que o dia pertence (na diária, o próprio dia). */
  cycleStart: Date;
  cycleEnd: Date;
  cycleDue: Date;
}

/** O ciclo que contém hoje e ainda não é devido (pós-pago em andamento). */
export interface CurrentCycle {
  start: Date;
  end: Date;
  due: Date;
  period: RatePeriod;
  /** O que já correu do ciclo até hoje (informativo — ainda não é devido). */
  accrued: number;
  amount: number;
  /** Vencimento da conta, quando `due` foi antecipado (domingo/feriado). */
  nominalDue?: Date;
}

export interface RentLedger {
  /** Início da janela (o "contar a partir de" ou a janela do filtro). */
  from: Date;
  /** Fim da janela: hoje (Brasília) ou o fim da locação. */
  through: Date;
  /**
   * Até quando um PAGAMENTO conta: o próprio `through`, salvo na locação já
   * encerrada sem filtro, em que NÃO tem limite (null) — o saldo de quem
   * devolveu o veículo é pago DEPOIS do fim (a cobrança do saldo devedor vence na
   * validade do link), e antes esse pagamento caía fora da janela e não abatia.
   */
  paymentsThrough: Date | null;
  fromIsManual: boolean;
  /** De onde vem o início: "contar a partir de", 1ª cobrança ou a retirada (dia seguinte no pós-pago). */
  fromSource: "MANUAL" | "FIRST_CHARGE" | "HANDOVER";
  filtered: boolean;
  /** Dias de ciclos JÁ DEVIDOS dentro da janela — é isso que entra no saldo. */
  dueDays: LedgerDay[];
  /** Dias do ciclo em curso dentro da janela (ainda não devidos). */
  upcomingDays: LedgerDay[];
  current: CurrentCycle | null;
  /** Quantos ciclos devidos por periodicidade ("20 diárias", "3 semanas"). */
  cyclesByPeriod: Partial<Record<RatePeriod, number>>;
}

/**
 * Onde a contagem começa: o "contar a partir de" do staff, senão o começo do
 * ciclo da 1ª cobrança de aluguel (pós-pago: o ciclo que termina nela;
 * pré-pago: o que começa nela), senão a retirada do veículo (ou o início).
 */
function anchorOf(rental: Rental, charges: Payment[]): Date {
  if (rental.rentReconcileFrom) return utcDay(new Date(rental.rentReconcileFrom));
  // A vigência da cobrança (referenceDate) — não o vencimento, que pode ter
  // sido antecipado por domingo/feriado (a semana de 20/11 vence 19/11).
  const first = charges
    .filter((c) => c.purpose === "RENT" && c.dueDate != null)
    .map((c) => utcDay(new Date((c.referenceDate ?? c.dueDate) as Date)))
    .sort((a, b) => a.getTime() - b.getTime())[0];
  if (!first) return utcDay(rentCountStartOf(rental));
  if (rental.rentBillingTiming === "CYCLE_START") return first;
  switch (periodOn(rental, first)) {
    case "WEEKLY":
      return addDays(first, -6);
    case "MONTHLY":
      return addDays(
        new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 1, first.getUTCDate())),
        1,
      );
    case "YEARLY":
      return addDays(
        new Date(Date.UTC(first.getUTCFullYear() - 1, first.getUTCMonth(), first.getUTCDate())),
        1,
      );
    default:
      return first;
  }
}

/**
 * O razão de dias do aluguel: anda pelos ciclos da linha do tempo de valores
 * desde o início da conta e separa o que JÁ É DEVIDO (ciclos vencidos —
 * pós-pago no vencimento, pré-pago no começo) do ciclo em curso. Na diária o
 * ciclo é o dia, então "devido" é tudo até hoje; num semanal pós-pago no meio
 * da semana, os dias da semana corrente ficam de fora do saldo — um cliente
 * em dia não aparece devendo o que ainda nem venceu.
 *
 * É a base comum da conciliação, do extrato do cliente e dos débitos.
 */
export function buildRentLedger(input: {
  rental: Rental;
  charges: Payment[];
  /** Hoje, data de calendário em Brasília (meia-noite UTC). */
  today: Date;
  /** Janela do filtro da tela: só ESTREITA; janela vazia é ignorada. */
  period?: { from?: Date | null; through?: Date | null };
}): RentLedger | null {
  const { rental, charges, today } = input;
  if (isRentVoid(rental)) return null;
  const anchor = anchorOf(rental, charges);
  const end = rental.endDate ? utcDay(new Date(rental.endDate)) : null;
  const ended = end != null && end <= today;
  const baseThrough = end && end < today ? end : utcDay(today);
  if (baseThrough < anchor) return null;

  const wantFrom = input.period?.from ? utcDay(input.period.from) : null;
  const wantThrough = input.period?.through ? utcDay(input.period.through) : null;
  let from = wantFrom && wantFrom > anchor ? wantFrom : anchor;
  let through = wantThrough && wantThrough < baseThrough ? wantThrough : baseThrough;
  if (through < from) {
    from = anchor;
    through = baseThrough;
  }

  const dueDays: LedgerDay[] = [];
  const upcomingDays: LedgerDay[] = [];
  const cyclesByPeriod: Partial<Record<RatePeriod, number>> = {};
  let current: CurrentCycle | null = null;

  let steps = 0;
  for (const cycle of rentCyclesFrom(rental, anchor, rental.rentBillingTiming)) {
    if (cycle.start > baseThrough || steps++ >= MAX_CYCLES) break;
    // Locação encerrada: o que correu até o fim é devido, mesmo no meio do ciclo.
    const due = isCycleDue(cycle, today) || ended;
    const days = cycle.days.filter((d) => !end || d.date <= end);
    // Pré-pago: o ciclo vence no PRIMEIRO dia e é devido inteiro a partir dali
    // — contar só até hoje faria o adiantamento do resto da semana/mês cobrir
    // uma semana anterior que ficou sem pagar. Só quando a janela termina hoje:
    // um "até" escolhido no filtro continua cortando.
    const upTo =
      due && !ended && cycle.nominalDue.getTime() === cycle.start.getTime() &&
      through.getTime() === utcDay(today).getTime() && cycle.end > through
        ? cycle.end
        : through;
    const inWindow = days.filter((d) => d.date >= from && d.date <= upTo);
    const tagged = inWindow.map((d) => ({
      ...d,
      period: cycle.period,
      cycleStart: cycle.start,
      cycleEnd: cycle.end,
      cycleDue: cycle.due,
    }));
    if (due) {
      dueDays.push(...tagged);
      if (tagged.some((d) => d.accrual > 0)) {
        cyclesByPeriod[cycle.period] = (cyclesByPeriod[cycle.period] ?? 0) + 1;
      }
    } else {
      upcomingDays.push(...tagged.filter((d) => d.date <= utcDay(today)));
      if (cycle.start <= utcDay(today)) {
        current = {
          start: cycle.start,
          end: cycle.end,
          due: cycle.due,
          nominalDue: cycle.nominalDue,
          period: cycle.period,
          accrued:
            Math.round(
              days
                .filter((d) => d.date <= utcDay(today))
                .reduce((s, d) => s + d.accrual, 0) * 100,
            ) / 100,
          amount: cycle.amount,
        };
      }
    }
  }

  const filtered =
    from.getTime() !== anchor.getTime() ||
    through.getTime() !== baseThrough.getTime();
  return {
    from,
    through,
    paymentsThrough: ended && !filtered ? null : through,
    fromIsManual: rental.rentReconcileFrom != null,
    fromSource: rental.rentReconcileFrom
      ? "MANUAL"
      : charges.some((c) => c.purpose === "RENT" && c.dueDate != null)
        ? "FIRST_CHARGE"
        : "HANDOVER",
    filtered,
    dueDays,
    upcomingDays,
    current,
    cyclesByPeriod,
  };
}
