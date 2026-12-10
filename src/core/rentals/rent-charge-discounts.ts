import { isRentLike, type Payment } from "../payments/payment.entity";
import type { Rental } from "./rental.entity";
import type { ReceiptLike } from "./rent-reconciliation";
import { buildRentStatement } from "./rent-statement";

const CENT = 0.005;
const round2 = (n: number) => Math.round(n * 100) / 100;
const utcDay = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

const isSettled = (p: Payment) => p.status === "RECEIVED" || p.status === "CONFIRMED";

/**
 * Quanto do que FALTOU em cada cobrança de aluguel paga a menos foi coberto
 * por um desconto da casa (`rentCredits`). O desconto não aponta para uma
 * cobrança — ele cai num dia —, então a regra é a do extrato "dia a dia"
 * (`buildRentStatement` em BY_DAY): cada desconto vale para a vigência de
 * vencimento mais próxima da data dele, e a cobrança é dona da vigência do
 * próprio vencimento (ou do "referente a"). O desconto que o extrato pôs na
 * vigência da cobrança abate o que faltou nela; sem isso o card dizia
 * "faltam R$ 50" enquanto o extrato mostrava a semana quitada com o desconto.
 * Chave = id da cobrança; só entram as que tiveram algum abatimento.
 */
export function rentChargeDiscounts(input: {
  rental: Rental;
  charges: Payment[];
  receipts?: ReceiptLike[];
  /** Hoje, data de calendário em Brasília (meia-noite UTC). */
  today: Date;
}): Map<string, number> {
  const discounts = new Map<string, number>();
  const short = input.charges
    .filter(
      (c) =>
        isRentLike(c.purpose) &&
        c.dueDate != null &&
        isSettled(c) &&
        (c.paidValue ?? c.amount) < c.amount - CENT,
    )
    .sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime());
  if (!short.length || !input.rental.rentCredits.length) return discounts;

  const statement = buildRentStatement({ ...input, mode: "BY_DAY" });
  if (!statement) return discounts;

  // Desconto que o extrato pôs em cada vigência (chave = início do ciclo).
  const creditLeft = new Map<number, number>();
  for (const cycle of statement.cycles) {
    const credit = cycle.paidBy
      .filter((p) => p.kind === "credit")
      .reduce((s, p) => s + p.amount, 0);
    if (credit > CENT) creditLeft.set(cycle.start.getTime(), credit);
  }

  for (const c of short) {
    const forDate = utcDay(new Date(c.referenceDate ?? c.dueDate!));
    const cycle = statement.cycles.find((y) => y.start <= forDate && y.end >= forDate);
    if (!cycle) continue;
    const left = creditLeft.get(cycle.start.getTime()) ?? 0;
    const missing = c.amount - (c.paidValue ?? c.amount);
    const take = round2(Math.min(left, missing));
    if (take <= CENT) continue;
    discounts.set(c.id, take);
    creditLeft.set(cycle.start.getTime(), left - take);
  }
  return discounts;
}
