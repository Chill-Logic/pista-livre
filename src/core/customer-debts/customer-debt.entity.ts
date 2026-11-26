import type { StatementDay } from "../rentals/rent-statement";

export const CUSTOMER_DEBT_ORIGINS = [
  "CLAIM",
  "DAMAGES",
  "TRAFFIC_FINE",
  "SETTLEMENT",
  "OTHER",
] as const;
export type CustomerDebtOrigin = (typeof CUSTOMER_DEBT_ORIGINS)[number];

/**
 * Débito do CLIENTE com a gente (sinistro, avaria, multa…). O saldo nunca é
 * guardado: é o valor menos o que a parte da diária já abateu (derivado dos
 * pagamentos de aluguel) menos os pagamentos diretos.
 */
export interface CustomerDebt {
  id: string;
  customerId: string;
  origin: CustomerDebtOrigin;
  description: string | null;
  amount: number;
  /** Dia do fato (data de calendário). */
  incurredAt: Date;
  /** Começa a abater a partir deste dia — antes dele, a diária é só aluguel. */
  startsAt: Date;
  notes: string | null;
  /** A manutenção nossa que o cliente ressarce (null = não veio de uma). */
  maintenanceId: string | null;
  /** A despesa nossa que o cliente ressarce (null = não veio de uma). */
  expenseId: string | null;
  createdByUserId: string | null;
  createdAt: Date;
}

/** Pagamento DIRETO no débito (à vista, fora da diária). */
export interface CustomerDebtPayment {
  id: string;
  debtId: string;
  amount: number;
  paidAt: Date;
  notes: string | null;
  createdAt: Date;
}

/** Quanto de um dia pago foi para débito, e de qual locação. */
export interface DebtContribution {
  rentalId: string;
  date: Date;
  amount: number;
}

const CENT = 0.005;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Quanto de cada diária paga foi parcela de débito. ALUGUEL PRIMEIRO: dos
 * pagamentos que caíram numa diária, a parte de aluguel (diária − parcela) se
 * enche antes; só o que passar dela abate débito. Diária paga inteira abate a
 * parcela toda; paga em parte, só o que passou do aluguel.
 */
export function rentDebtContributions(
  rentalId: string,
  days: StatementDay[],
): DebtContribution[] {
  return days.flatMap((d) => {
    if (d.debtShare <= 0 || d.allocated <= 0) return [];
    const rentPart = d.rate - d.debtShare;
    const amount = Math.min(d.debtShare, Math.max(0, d.allocated - rentPart));
    return amount > 0 ? [{ rentalId, date: d.date, amount }] : [];
  });
}

export interface DebtStanding {
  debt: CustomerDebt;
  paidFromRent: number;
  paidDirect: number;
  balance: number;
  /** Dia em que o saldo zerou (null = em aberto). */
  settledAt: Date | null;
}

/** Quanto de uma contribuição de aluguel foi de fato para débito, e quando. */
export interface AppliedContribution {
  rentalId: string;
  date: Date;
  toDebt: number;
}

/**
 * Abate a FILA de débitos do cliente: cada contribuição da diária vai para o
 * débito mais antigo em aberto que já começou a abater (`startsAt` ≤ o dia), e
 * o que sobra passa para o seguinte. Sem débito elegível, a contribuição é
 * aluguel (fica fora de `applied`). Pagamento direto abate o próprio débito.
 *
 * Pura e cronológica: no mesmo dia, o pagamento direto vem antes. É assim que
 * um débito criado hoje não absorve diárias que já passaram.
 */
export function amortizeCustomerDebts(input: {
  debts: CustomerDebt[];
  payments: CustomerDebtPayment[];
  contributions: DebtContribution[];
}): { standings: DebtStanding[]; applied: AppliedContribution[] } {
  const queue = [...input.debts].sort(
    (a, b) =>
      a.startsAt.getTime() - b.startsAt.getTime() ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const state = new Map(
    queue.map((d) => [
      d.id,
      { fromRent: 0, direct: 0, balance: d.amount, settledAt: null as Date | null },
    ]),
  );
  const settle = (debtId: string, date: Date) => {
    const s = state.get(debtId)!;
    if (s.balance <= CENT && !s.settledAt) s.settledAt = date;
  };

  type Event =
    | { kind: "payment"; date: Date; debtId: string; amount: number }
    | { kind: "rent"; date: Date; rentalId: string; amount: number };
  const events: Event[] = [
    ...input.payments.map((p) => ({
      kind: "payment" as const,
      date: p.paidAt,
      debtId: p.debtId,
      amount: p.amount,
    })),
    ...input.contributions.map((c) => ({
      kind: "rent" as const,
      date: c.date,
      rentalId: c.rentalId,
      amount: c.amount,
    })),
  ].sort(
    (a, b) =>
      a.date.getTime() - b.date.getTime() ||
      (a.kind === b.kind ? 0 : a.kind === "payment" ? -1 : 1),
  );

  const applied: AppliedContribution[] = [];
  for (const e of events) {
    if (e.kind === "payment") {
      const s = state.get(e.debtId);
      if (!s) continue;
      const take = Math.min(e.amount, Math.max(0, s.balance));
      s.direct += take;
      s.balance -= take;
      settle(e.debtId, e.date);
      continue;
    }
    let left = e.amount;
    let toDebt = 0;
    for (const debt of queue) {
      if (left <= 0) break;
      const s = state.get(debt.id)!;
      if (s.balance <= CENT || debt.startsAt.getTime() > e.date.getTime()) continue;
      const take = Math.min(left, s.balance);
      s.fromRent += take;
      s.balance -= take;
      left -= take;
      toDebt += take;
      settle(debt.id, e.date);
    }
    if (toDebt > 0) applied.push({ rentalId: e.rentalId, date: e.date, toDebt });
  }

  return {
    standings: queue.map((debt) => {
      const s = state.get(debt.id)!;
      return {
        debt,
        paidFromRent: round2(s.fromRent),
        paidDirect: round2(s.direct),
        balance: round2(Math.max(0, s.balance)),
        settledAt: s.settledAt,
      };
    }),
    applied,
  };
}
