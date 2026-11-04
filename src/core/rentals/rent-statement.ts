import type { Payment } from "../payments/payment.entity";
import type { RatePeriod } from "../vehicles/vehicle.entity";
import { waivedReasonVisible, type Rental } from "./rental.entity";
import { buildRentLedger, type CurrentCycle, type LedgerDay } from "./rent-ledger";
import {
  paidRentInPeriod,
  reconcileRent,
  type ReceiptLike,
  type RentPaymentEntry,
} from "./rent-reconciliation";

const CENT = 0.005;

const round2 = (n: number) => Math.round(n * 100) / 100;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
/** Na diária o ciclo é o dia — marcar o fechamento seria marcar todos. */
const closesCycle = (d: LedgerDay): RatePeriod | null =>
  d.period !== "DAILY" && d.date.getTime() === d.cycleEnd.getTime() ? d.period : null;

/**
 * Situação de um dia no extrato:
 * - PAID / PARTIAL / OPEN: dia que cobra, quitado, em parte ou em aberto;
 * - WAIVED: abonado (ex.: manutenção paga pelo locatário);
 * - OFF: dia da semana que não cobra (ex.: domingo);
 * - UPCOMING: dia do ciclo em curso, que ainda não venceu (não é falta).
 */
export type StatementDayState =
  | "PAID"
  | "PARTIAL"
  | "OPEN"
  | "WAIVED"
  | "OFF"
  | "UPCOMING";

export interface StatementDay {
  /** Data de calendário (meia-noite UTC). */
  date: Date;
  state: StatementDayState;
  /** Dia do pix que terminou de quitar esta diária (PAID). */
  paidOn: Date | null;
  /** Quanto falta (PARTIAL/OPEN). */
  missing: number;
  /** Motivo do abono (WAIVED), só quando pode ir para o cliente. */
  reason: string | null;
  /** Quanto o dia deve (diária, ou valor ÷ dias do ciclo; 0 se não cobra). */
  rate: number;
  /** Quanto dos pagamentos foi para este dia. */
  allocated: number;
  /** Do devido no dia, quanto é parcela de débito (0 = nenhuma). */
  debtShare: number;
  /** Último dia de um ciclo semanal/mensal/anual: a periodicidade dele (na diária, sempre null). */
  closesCycle: RatePeriod | null;
}

/**
 * Como os pagamentos se distribuem nos dias do extrato (o saldo é o mesmo):
 * - OLDEST ("saldo devedor"): cada pagamento abate o dia em aberto mais antigo,
 *   então o atraso vira um bloco contínuo no fim;
 * - BY_DAY ("dia a dia"): cada pagamento vale para o dia em que caiu, então o
 *   calendário mostra os buracos onde eles de fato aconteceram.
 */
export type StatementMode = "OLDEST" | "BY_DAY";

export interface RentStatement {
  mode: StatementMode;
  from: Date;
  through: Date;
  rate: number;
  days: StatementDay[];
  /** Pagamentos e descontos, do mais antigo ao mais novo. */
  payments: RentPaymentEntry[];
  totalPaid: number;
  /** Quanto falta (0 quando em dia). Mesmo número da conciliação. */
  balance: number;
  /** Pago além de todas as diárias até hoje. */
  credit: number;
  /** Diárias em aberto ou pagas em parte. */
  openDays: number;
  /** Primeiro dia ainda não quitado. */
  openFrom: Date | null;
  /** Último dia quitado em sequência (null = nenhum). */
  paidThrough: Date | null;
  /** Ciclo em curso (ainda não devido). */
  current: CurrentCycle | null;
}

/**
 * O extrato do ALUGUEL para o cliente, em qualquer periodicidade: cada dia do
 * período e como ficou. Os pagamentos abatem o dia em aberto MAIS ANTIGO
 * primeiro, não importa em qual cobrança o pix entrou — assim o atraso
 * aparece como um bloco contínuo no fim ("pago até 19/10"), e não como buracos
 * espalhados. Os dias do ciclo em curso (ainda não devido) aparecem "em
 * curso", nunca como falta. Mesmo razão e mesmos pagamentos da conciliação,
 * então o saldo é o mesmo.
 */
export function buildRentStatement(input: {
  rental: Rental;
  charges: Payment[];
  /** Pix registrados na locação (fora do gateway). */
  receipts?: ReceiptLike[];
  /** Hoje, data de calendário em Brasília (meia-noite UTC). */
  today: Date;
  /** Janela do filtro da tela (ver `reconcileRent`). */
  period?: { from?: Date | null; through?: Date | null };
  /** Distribuição dos pagamentos no calendário (default: OLDEST). */
  mode?: StatementMode;
}): RentStatement | null {
  const mode = input.mode ?? "OLDEST";
  const { rental, charges } = input;
  const reconciliation = reconcileRent(input);
  const ledger = buildRentLedger(input);
  if (!reconciliation || !ledger) return null;
  const { from, through, rate } = reconciliation;

  const payments = paidRentInPeriod(rental, charges, from, through, input.receipts).sort(
    (a, b) => a.paidAt.getTime() - b.paidAt.getTime(),
  );
  // Motivo do abono só sai para o cliente quando o staff liberou — ou quando é
  // o dia que a regra não cobra (ex.: domingo), que sempre mostra.
  const reasons = new Map(
    rental.billingWaivedDays.map((d) => [
      d.date,
      waivedReasonVisible(d) ||
      rental.billingSkipWeekdays.includes(new Date(`${d.date}T00:00:00Z`).getUTCDay())
        ? d.reason
        : null,
    ]),
  );

  const billable = ledger.dueDays.filter((d) => !d.waived && !d.off && d.accrual > 0);
  const { allocated, paidOn } =
    mode === "BY_DAY" ? allocateByDay(billable, payments) : allocateOldest(billable, payments);

  const days: StatementDay[] = [];
  let i = 0;
  for (const d of ledger.dueDays) {
    const base = { date: d.date, reason: null, rate: d.accrual, debtShare: d.debtShare, closesCycle: closesCycle(d) };
    if (d.waived) {
      days.push({ ...base, state: "WAIVED", paidOn: null, missing: 0, allocated: 0, reason: reasons.get(dayKey(d.date)) ?? null });
      continue;
    }
    if (d.off || d.accrual <= 0) {
      days.push({ ...base, state: "OFF", paidOn: null, missing: 0, allocated: 0 });
      continue;
    }
    const need = d.accrual - allocated[i];
    const state: StatementDayState =
      need <= CENT ? "PAID" : need < d.accrual - CENT ? "PARTIAL" : "OPEN";
    days.push({
      ...base,
      state,
      paidOn: state === "PAID" ? paidOn[i] : null,
      missing: state === "PAID" ? 0 : round2(need),
      allocated: state === "PAID" ? d.accrual : allocated[i],
    });
    i += 1;
  }
  for (const d of ledger.upcomingDays) {
    days.push({ date: d.date, state: "UPCOMING", paidOn: null, missing: 0, reason: null, rate: d.accrual, allocated: 0, debtShare: d.debtShare, closesCycle: closesCycle(d) });
  }

  const unpaid = days.filter((d) => d.state === "OPEN" || d.state === "PARTIAL");
  const billed = days.filter((d) => d.state === "PAID" || d.state === "PARTIAL" || d.state === "OPEN");
  const firstUnpaid = billed.findIndex((d) => d.state !== "PAID");
  const lastPaid = firstUnpaid === -1 ? billed.at(-1) : billed[firstUnpaid - 1];

  return {
    mode,
    from,
    through,
    rate,
    days,
    payments,
    totalPaid: round2(reconciliation.paid + reconciliation.credits),
    balance: round2(Math.max(0, reconciliation.balance)),
    credit: round2(Math.max(0, -reconciliation.balance)),
    openDays: unpaid.length,
    openFrom: unpaid[0]?.date ?? null,
    paidThrough: lastPaid?.date ?? null,
    current: ledger.current,
  };
}

type BillableDay = { date: Date; accrual: number; cycleStart: Date; cycleDue: Date };
interface Allocation {
  /** Quanto dos pagamentos foi para cada dia que cobra (mesma ordem). */
  allocated: number[];
  /** Dia do pagamento que por último entrou em cada dia. */
  paidOn: (Date | null)[];
}

/**
 * Cascata: cada pagamento vai enchendo os dias devidos, do mais antigo para a
 * frente. Sem arredondar no meio — num semanal o dia vale valor ÷ 7.
 */
function allocateOldest(days: BillableDay[], payments: RentPaymentEntry[]): Allocation {
  const allocated = days.map(() => 0);
  const paidOn: (Date | null)[] = days.map(() => null);
  let i = 0;
  for (const p of payments) {
    let left = p.amount;
    while (left > CENT && i < days.length) {
      const take = Math.min(days[i].accrual - allocated[i], left);
      allocated[i] += take;
      left -= take;
      if (take > 0) paidOn[i] = p.paidAt;
      if (days[i].accrual - allocated[i] <= CENT) i += 1;
    }
  }
  return { allocated, paidOn };
}

/**
 * Cada pagamento vale para o CICLO em que caiu: o primeiro que ainda não tinha
 * vencido quando ele foi pago (na diária, o próprio dia; caiu em dia que não
 * cobra, o próximo que cobra). Enche esse ciclo; o que sobra tapa primeiro os
 * buracos para TRÁS, do mais recente para o mais antigo (quem deve dois dias e
 * paga os dois no segundo fica em dia), e só então vai para a frente como
 * adiantamento. Pagamento que não sobra não mexe no passado — então o buraco
 * aparece onde ele de fato aconteceu, que é o que o cliente precisa ver.
 */
function allocateByDay(days: BillableDay[], payments: RentPaymentEntry[]): Allocation {
  const allocated = days.map(() => 0);
  const paidOn: (Date | null)[] = days.map(() => null);
  const fill = (i: number, left: number, at: Date) => {
    const take = Math.min(days[i].accrual - allocated[i], left);
    if (take <= 0) return left;
    allocated[i] += take;
    paidOn[i] = at;
    return left - take;
  };

  for (const p of payments) {
    let left = p.amount;
    let start = days.findIndex((d) => d.cycleDue >= p.paidAt);
    if (start === -1) start = days.length;
    let end = start;
    while (end < days.length && days[end].cycleStart.getTime() === days[start].cycleStart.getTime()) {
      end += 1;
    }
    for (let i = start; i < end && left > CENT; i += 1) left = fill(i, left, p.paidAt);
    for (let i = start - 1; i >= 0 && left > CENT; i -= 1) left = fill(i, left, p.paidAt);
    for (let i = end; i < days.length && left > CENT; i += 1) left = fill(i, left, p.paidAt);
  }
  return { allocated, paidOn };
}
