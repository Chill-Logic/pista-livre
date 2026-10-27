import { rateOn } from "./rate-segments";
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
  /** Recortado por um filtro de período (só a janela, não o contrato todo). */
  filtered: boolean;
  /** Até quando se conta: hoje (Brasília) ou o fim da locação, o que vier antes. */
  through: Date;
  /** Diárias que deveriam ter sido cobradas no período. */
  billableDays: number;
  /** Dias do período que não cobram, por motivo. */
  skippedWeekdays: number;
  waivedDays: number;
  /** Diária vigente no último dia do período. */
  rate: number;
  /** A diária mudou dentro do período (cada dia contou com o seu valor). */
  mixedRates: boolean;
  /** Σ diária vigente em cada dia que cobra — o que DEVERIA ter sido cobrado. */
  expected: number;
  /** Soma do valor original das cobranças de aluguel do período. */
  charged: number;
  chargedCount: number;
  /** O que entrou de fato (diária não tem multa/juros a descontar). */
  paid: number;
  paidCount: number;
  /** Cobranças do período ainda em aberto (valor original). */
  open: number;
  openCount: number;
  /** expected − paid: quanto falta pagar das diárias até aqui. */
  balance: number;
}

/**
 * O que foi pago abatendo DIÁRIA: tudo o que entrou, em dia ou atrasado. A
 * diária não tem multa/juros (`isSurchargeFreeCharge`), então o que passar do
 * valor de uma cobrança é adiantamento de outra (R$ 100 hoje + R$ 70 amanhã =
 * duas diárias), nunca multa a descartar.
 */
const paidTowardRent = (p: Payment): number => p.paidValue ?? p.amount;

const isPaid = (p: Payment) => p.status === "RECEIVED" || p.status === "CONFIRMED";

/**
 * Cobranças de aluguel do período (por vencimento) — o mesmo recorte para a
 * conciliação e para o extrato do cliente, senão os dois saldos discordam.
 */
export function rentChargesInPeriod(
  charges: Payment[],
  from: Date,
  through: Date,
): (Payment & { dueDate: Date })[] {
  return (
    charges.filter(
      (c) => c.purpose === "RENT" && c.dueDate != null,
    ) as (Payment & { dueDate: Date })[]
  ).filter((c) => {
    const d = utcDay(new Date(c.dueDate));
    return d >= from && d <= through;
  });
}

/** Pix registrado na locação (`RentReceipt`), no que importa à conta. */
export interface ReceiptLike {
  amount: number;
  receivedAt: Date;
}

/**
 * Pagamentos de aluguel do período, como o dinheiro chegou: as baixas das
 * cobranças (Asaas e manuais) MAIS os pix registrados na locação. A baixa que
 * veio da distribuição de um pix (`settledByReceipt`) fica de fora — o pix já
 * está contado, e contar os dois dobraria o valor.
 */
export function paidRentInPeriod(
  charges: Payment[],
  from: Date,
  through: Date,
  receipts: ReceiptLike[] = [],
): { paidAt: Date; amount: number }[] {
  const fromCharges = rentChargesInPeriod(charges, from, through)
    .filter((c) => isPaid(c) && !c.settledByReceipt)
    .map((c) => ({
      paidAt: utcDay(new Date(c.paidAt ?? c.dueDate)),
      amount: paidTowardRent(c),
    }));
  const fromReceipts = receipts
    .map((r) => ({ paidAt: utcDay(new Date(r.receivedAt)), amount: r.amount }))
    .filter((r) => r.paidAt >= from && r.paidAt <= through);
  return [...fromCharges, ...fromReceipts];
}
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
  /** Pix registrados na locação (fora do gateway). */
  receipts?: ReceiptLike[];
  /** Hoje, data de calendário em Brasília (meia-noite UTC). */
  today: Date;
  /**
   * Janela para olhar (filtro da tela). Só ESTREITA o período — nunca começa
   * antes do "contar a partir de" nem passa de hoje/fim da locação. Janela
   * vazia é ignorada (melhor mostrar tudo do que sumir com o card).
   */
  period?: { from?: Date | null; through?: Date | null };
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
  const baseFrom = rental.rentReconcileFrom
    ? utcDay(new Date(rental.rentReconcileFrom))
    : (firstCharge ?? utcDay(new Date(rental.startDate)));
  const end = rental.endDate ? utcDay(new Date(rental.endDate)) : null;
  const baseThrough = end && end < today ? end : today;
  if (baseThrough < baseFrom) return null;

  const wantFrom = input.period?.from ? utcDay(input.period.from) : null;
  const wantThrough = input.period?.through
    ? utcDay(input.period.through)
    : null;
  let from = wantFrom && wantFrom > baseFrom ? wantFrom : baseFrom;
  let through =
    wantThrough && wantThrough < baseThrough ? wantThrough : baseThrough;
  if (through < from) {
    from = baseFrom;
    through = baseThrough;
  }
  const filtered =
    from.getTime() !== baseFrom.getTime() ||
    through.getTime() !== baseThrough.getTime();

  const skip = nonBillingDaysOf(rental);
  const waived = new Set(skip.dates);

  let billableDays = 0;
  let skippedWeekdays = 0;
  let waivedDays = 0;
  let expectedSum = 0;
  const ratesSeen = new Set<number>();
  for (
    let d = new Date(from), i = 0;
    d <= through && i < MAX_DAYS;
    d = new Date(d.getTime() + DAY_MS), i += 1
  ) {
    if (waived.has(dayKey(d))) waivedDays += 1;
    else if (isNonBillingDay(d, skip)) skippedWeekdays += 1;
    else {
      billableDays += 1;
      // Cada dia com o valor VIGENTE nele: mudar a diária não reescreve o
      // que já passou.
      const dayRate = rateOn(rental, d);
      expectedSum += dayRate;
      ratesSeen.add(dayRate);
    }
  }

  const inPeriod = rentChargesInPeriod(charges, from, through);

  const payments = paidRentInPeriod(charges, from, through, input.receipts);
  const openCharges = inPeriod.filter(isOpen);
  const expected = round2(expectedSum);
  const paid = round2(payments.reduce((s, p) => s + p.amount, 0));

  return {
    from,
    fromIsManual: rental.rentReconcileFrom != null,
    filtered,
    through,
    billableDays,
    skippedWeekdays,
    waivedDays,
    rate: rateOn(rental, through),
    mixedRates: ratesSeen.size > 1,
    expected,
    charged: round2(inPeriod.reduce((s, c) => s + c.amount, 0)),
    chargedCount: inPeriod.length,
    paid,
    paidCount: payments.length,
    open: round2(openCharges.reduce((s, c) => s + c.amount, 0)),
    openCount: openCharges.length,
    balance: round2(expected - paid),
  };
}
