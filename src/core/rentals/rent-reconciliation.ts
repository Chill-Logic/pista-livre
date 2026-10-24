import type { Payment } from "../payments/payment.entity";
import type { Rental } from "./rental.entity";
import { isNonBillingDay, nonBillingDaysOf } from "./rent-schedule";

const DAY_MS = 86_400_000;

/** Teto do período conciliado — locação muito antiga não vira laço longo. */
const MAX_DAYS = 3660;

const round2 = (n: number) => Math.round(n * 100) / 100;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const utcDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export interface RentReconciliation {
  /**
   * Início da conta: o que o staff definiu (`rentReconcileFrom`) ou a 1ª
   * cobrança de aluguel (ou o início da locação).
   */
  from: Date;
  /** O início foi definido à mão, não derivado das cobranças. */
  fromIsManual: boolean;
  /** Até quando se conta: hoje (Brasília) ou o fim da locação, o que vier antes. */
  through: Date;
  /** Diárias que deveriam ter sido cobradas no período. */
  billableDays: number;
  /** Dias do período que não cobram, por motivo. */
  skippedWeekdays: number;
  waivedDays: number;
  rate: number;
  /** billableDays × diária — o que DEVERIA ter sido cobrado, sem multa/juros. */
  expected: number;
  /** Soma do valor original das cobranças de aluguel do período. */
  charged: number;
  chargedCount: number;
  /** O que entrou de fato, sem a multa/juros de quem pagou atrasado. */
  paid: number;
  paidCount: number;
  /** Cobranças do período ainda em aberto (valor original). */
  open: number;
  openCount: number;
  /** expected − paid: quanto falta pagar das diárias até aqui. */
  balance: number;
}

/**
 * O que foi pago abatendo DIÁRIA. Pago em dia, conta o valor inteiro — o que
 * passar do valor é adiantamento (pagou R$ 100 hoje, R$ 70 amanhã). Pago
 * atrasado, o excedente é multa/juros e fica de fora: a pergunta é quanto das
 * diárias está quitado, não quanto entrou no caixa.
 */
function paidTowardRent(p: Payment): number {
  const paid = p.paidValue ?? p.amount;
  if (!p.dueDate || !p.paidAt) return paid;
  const late = utcDay(new Date(p.paidAt)) > utcDay(new Date(p.dueDate));
  return late ? Math.min(paid, p.amount) : paid;
}

const isPaid = (p: Payment) => p.status === "RECEIVED" || p.status === "CONFIRMED";
const isOpen = (p: Payment) => p.status === "PENDING" || p.status === "OVERDUE";

/**
 * Concilia a DIÁRIA: quanto era devido (dias que cobram × diária) contra quanto
 * foi pago — é a diferença entre os dois que importa. Quanto foi cobrado vem
 * junto como apoio: as cobranças são o meio, podem cair em outro dia ou receber
 * o pagamento de outra diária sem que o locatário deva nada. Sem multa/juros.
 *
 * Usa a diária ATUAL da locação para todo o período; mudança de valor no meio
 * não é reconstruída. Só faz sentido na periodicidade diária (null nas outras).
 */
export function reconcileDailyRent(input: {
  rental: Rental;
  charges: Payment[];
  /** Hoje, data de calendário em Brasília (meia-noite UTC). */
  today: Date;
}): RentReconciliation | null {
  const { rental, charges, today } = input;
  if (rental.ratePeriod !== "DAILY") return null;

  const rent = charges.filter(
    (c) => c.purpose === "RENT" && c.dueDate != null,
  ) as (Payment & { dueDate: Date })[];

  const firstCharge = rent.reduce<Date | null>((min, c) => {
    const d = utcDay(new Date(c.dueDate));
    return !min || d < min ? d : min;
  }, null);
  // O staff pode dizer de quando conta (ex.: cobranças antigas acertadas por
  // fora); sem isso, a partir da 1ª cobrança de aluguel.
  const from = rental.rentReconcileFrom
    ? utcDay(new Date(rental.rentReconcileFrom))
    : (firstCharge ?? utcDay(new Date(rental.startDate)));
  const end = rental.endDate ? utcDay(new Date(rental.endDate)) : null;
  const through = end && end < today ? end : today;
  if (through < from) return null;

  const skip = nonBillingDaysOf(rental);
  const waived = new Set(skip.dates);

  let billableDays = 0;
  let skippedWeekdays = 0;
  let waivedDays = 0;
  for (
    let d = new Date(from), i = 0;
    d <= through && i < MAX_DAYS;
    d = new Date(d.getTime() + DAY_MS), i += 1
  ) {
    if (waived.has(dayKey(d))) waivedDays += 1;
    else if (isNonBillingDay(d, skip)) skippedWeekdays += 1;
    else billableDays += 1;
  }

  const inPeriod = rent.filter((c) => {
    const d = utcDay(new Date(c.dueDate));
    return d >= from && d <= through;
  });

  const paidCharges = inPeriod.filter(isPaid);
  const openCharges = inPeriod.filter(isOpen);
  const expected = round2(billableDays * rental.rate);
  const paid = round2(paidCharges.reduce((s, c) => s + paidTowardRent(c), 0));

  return {
    from,
    fromIsManual: rental.rentReconcileFrom != null,
    through,
    billableDays,
    skippedWeekdays,
    waivedDays,
    rate: rental.rate,
    expected,
    charged: round2(inPeriod.reduce((s, c) => s + c.amount, 0)),
    chargedCount: inPeriod.length,
    paid,
    paidCount: paidCharges.length,
    open: round2(openCharges.reduce((s, c) => s + c.amount, 0)),
    openCount: openCharges.length,
    balance: round2(expected - paid),
  };
}
