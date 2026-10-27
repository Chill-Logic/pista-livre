import { dailyDebtShareOn, rateOn } from "./rate-segments";
import type { Payment } from "../payments/payment.entity";
import { waivedReasonVisible, type Rental } from "./rental.entity";
import {
  paidRentInPeriod,
  reconcileDailyRent,
  type ReceiptLike,
} from "./rent-reconciliation";
import { isNonBillingDay, nonBillingDaysOf } from "./rent-schedule";

const DAY_MS = 86_400_000;
const CENT = 0.005;

const round2 = (n: number) => Math.round(n * 100) / 100;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Situação de um dia no extrato:
 * - PAID / PARTIAL / OPEN: dia que cobra, quitado, em parte ou em aberto;
 * - WAIVED: abonado (ex.: manutenção paga pelo locatário);
 * - OFF: dia da semana que não cobra (ex.: domingo).
 */
export type StatementDayState = "PAID" | "PARTIAL" | "OPEN" | "WAIVED" | "OFF";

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
  /** Diária vigente no dia (0 nos dias que não cobram). */
  rate: number;
  /** Quanto dos pagamentos foi para esta diária. */
  allocated: number;
  /** Desta diária, quanto é parcela de débito (0 = nenhuma). */
  debtShare: number;
}

export interface DailyRentStatement {
  from: Date;
  through: Date;
  rate: number;
  days: StatementDay[];
  /** Os pagamentos, do mais antigo ao mais novo. */
  payments: { paidAt: Date; amount: number }[];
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
}

/**
 * O extrato da DIÁRIA para o cliente: cada dia do período e como ficou. Os
 * pagamentos abatem a diária em aberto MAIS ANTIGA primeiro, não importa em
 * qual cobrança o staff lançou o pix — assim o atraso aparece como um bloco
 * contínuo no fim ("pago até 19/10"), e não como buracos espalhados que
 * sugerem dias pulados. Derivado, nada guardado; usa o mesmo período e os
 * mesmos pagamentos da conciliação, então o saldo é o mesmo.
 */
export function buildDailyRentStatement(input: {
  rental: Rental;
  charges: Payment[];
  /** Pix registrados na locação (fora do gateway). */
  receipts?: ReceiptLike[];
  /** Hoje, data de calendário em Brasília (meia-noite UTC). */
  today: Date;
  /** Janela do filtro da tela (ver `reconcileDailyRent`). */
  period?: { from?: Date | null; through?: Date | null };
}): DailyRentStatement | null {
  const { rental, charges } = input;
  const reconciliation = reconcileDailyRent(input);
  if (!reconciliation) return null;
  const { from, through, rate } = reconciliation;

  const payments = paidRentInPeriod(
    charges,
    from,
    through,
    input.receipts,
  ).sort(
    (a, b) => a.paidAt.getTime() - b.paidAt.getTime(),
  );
  const skip = nonBillingDaysOf(rental);
  const reasons = new Map(
    rental.billingWaivedDays.map((d) => [
      d.date,
      // Dia que a regra não cobra (ex.: domingo) sempre mostra — inclusive os
      // abonados antes de existir a marca `auto`.
      waivedReasonVisible(d) ||
      rental.billingSkipWeekdays.includes(
        new Date(`${d.date}T00:00:00Z`).getUTCDay(),
      )
        ? d.reason
        : null,
    ]),
  );

  // Cascata: cada pix vai enchendo as diárias, da mais antiga para a frente.
  let p = 0;
  let left = payments[0]?.amount ?? 0;
  const days: StatementDay[] = [];
  for (let d = new Date(from); d <= through; d = new Date(d.getTime() + DAY_MS)) {
    const key = dayKey(d);
    if (reasons.has(key)) {
      days.push({ date: d, state: "WAIVED", paidOn: null, missing: 0, reason: reasons.get(key) ?? null, rate: 0, allocated: 0, debtShare: 0 });
      continue;
    }
    if (isNonBillingDay(d, skip)) {
      days.push({ date: d, state: "OFF", paidOn: null, missing: 0, reason: null, rate: 0, allocated: 0, debtShare: 0 });
      continue;
    }
    const dayRate = rateOn(rental, d);
    let need = dayRate;
    let paidOn: Date | null = null;
    while (need > CENT && p < payments.length) {
      const take = Math.min(need, left);
      need = round2(need - take);
      left = round2(left - take);
      paidOn = payments[p].paidAt;
      if (left <= CENT) {
        p += 1;
        left = payments[p]?.amount ?? 0;
      }
    }
    const state: StatementDayState =
      need <= CENT ? "PAID" : need < dayRate ? "PARTIAL" : "OPEN";
    days.push({
      date: d,
      state,
      paidOn: state === "PAID" ? paidOn : null,
      missing: state === "PAID" ? 0 : need,
      reason: null,
      rate: dayRate,
      allocated: round2(dayRate - (state === "PAID" ? 0 : need)),
      debtShare: dailyDebtShareOn(rental, d),
    });
  }

  const unpaid = days.filter((d) => d.state === "OPEN" || d.state === "PARTIAL");
  const billed = days.filter((d) => d.state !== "WAIVED" && d.state !== "OFF");
  const firstUnpaid = billed.findIndex((d) => d.state !== "PAID");
  const lastPaid =
    firstUnpaid === -1 ? billed.at(-1) : billed[firstUnpaid - 1];
  const balance = round2(Math.max(0, reconciliation.balance));
  const credit = round2(Math.max(0, -reconciliation.balance));

  return {
    from,
    through,
    rate,
    days,
    payments,
    totalPaid: reconciliation.paid,
    balance,
    credit,
    openDays: unpaid.length,
    openFrom: unpaid[0]?.date ?? null,
    paidThrough: lastPaid?.date ?? null,
  };
}
