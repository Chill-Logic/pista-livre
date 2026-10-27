import type { Payment } from "../payments/payment.entity";
import { waivedReasonVisible, type Rental } from "./rental.entity";
import { buildRentLedger, type CurrentCycle } from "./rent-ledger";
import {
  paidRentInPeriod,
  reconcileRent,
  type ReceiptLike,
  type RentPaymentEntry,
} from "./rent-reconciliation";

const CENT = 0.005;

const round2 = (n: number) => Math.round(n * 100) / 100;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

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
}

export interface RentStatement {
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
}): RentStatement | null {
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

  // Cascata: cada pagamento vai enchendo os dias devidos, do mais antigo para
  // a frente. Sem arredondar no meio — num semanal o dia vale valor ÷ 7.
  let p = 0;
  let left = payments[0]?.amount ?? 0;
  const days: StatementDay[] = [];
  for (const d of ledger.dueDays) {
    const base = { date: d.date, reason: null, rate: d.accrual, debtShare: d.debtShare };
    if (d.waived) {
      days.push({ ...base, state: "WAIVED", paidOn: null, missing: 0, allocated: 0, reason: reasons.get(dayKey(d.date)) ?? null });
      continue;
    }
    if (d.off || d.accrual <= 0) {
      days.push({ ...base, state: "OFF", paidOn: null, missing: 0, allocated: 0 });
      continue;
    }
    let need = d.accrual;
    let paidOn: Date | null = null;
    while (need > CENT && p < payments.length) {
      const take = Math.min(need, left);
      need -= take;
      left -= take;
      if (take > 0) paidOn = payments[p].paidAt;
      if (left <= CENT) {
        p += 1;
        left = payments[p]?.amount ?? 0;
      }
    }
    const state: StatementDayState =
      need <= CENT ? "PAID" : need < d.accrual - CENT ? "PARTIAL" : "OPEN";
    days.push({
      ...base,
      state,
      paidOn: state === "PAID" ? paidOn : null,
      missing: state === "PAID" ? 0 : round2(need),
      allocated: state === "PAID" ? d.accrual : d.accrual - need,
    });
  }
  for (const d of ledger.upcomingDays) {
    days.push({ date: d.date, state: "UPCOMING", paidOn: null, missing: 0, reason: null, rate: d.accrual, allocated: 0, debtShare: d.debtShare });
  }

  const unpaid = days.filter((d) => d.state === "OPEN" || d.state === "PARTIAL");
  const billed = days.filter((d) => d.state === "PAID" || d.state === "PARTIAL" || d.state === "OPEN");
  const firstUnpaid = billed.findIndex((d) => d.state !== "PAID");
  const lastPaid = firstUnpaid === -1 ? billed.at(-1) : billed[firstUnpaid - 1];

  return {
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
