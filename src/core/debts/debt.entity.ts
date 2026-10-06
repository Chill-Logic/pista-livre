/**
 * Débito da empresa: dinheiro que a locadora TOMOU emprestado. É o espelho do
 * Payment (lá nós cobramos; aqui nós devemos) e vive inteiro no nosso banco —
 * nenhum gateway conhece estes valores.
 *
 * O saldo NUNCA é persistido: deriva de principal + juros − soma dos pagamentos,
 * para não existirem duas verdades sobre quanto ainda falta pagar.
 */

/** De quem a empresa pegou emprestado. */
export const DEBT_LENDER_TYPES = [
  "CUSTOMER",
  "SUPPLIER",
  "USER",
  "OTHER",
] as const;
export type DebtLenderType = (typeof DEBT_LENDER_TYPES)[number];

/** Um pagamento feito ao credor (são N por dívida — amortização em pedaços). */
export interface DebtPayment {
  id: string;
  debtId: string;
  amount: number;
  paidAt: Date;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: Date;
}

export interface Debt {
  id: string;
  companyId: string | null;
  lenderType: DebtLenderType;
  /** Elo fino com quem já está na base (null quando lenderType = OTHER). */
  lenderCustomerId: string | null;
  lenderSupplierId: string | null;
  lenderUserId: string | null;
  /** Snapshot do nome: a lista não depende do cadastro continuar existindo. */
  lenderName: string;
  /** Valor originalmente emprestado. */
  principal: number;
  /** Juros SIMPLES sobre o valor original, em % (null = sem juros). */
  interestPercent: number | null;
  borrowedAt: Date;
  dueDate: Date | null;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** Pagamentos do mais recente para o mais antigo. */
  payments: DebtPayment[];
}

/** Quanto se deve hoje — tudo derivado, nada guardado. */
export interface DebtBalance {
  principal: number;
  /** Juros em reais (0 quando a dívida não tem juros). */
  interest: number;
  /** principal + juros: o total combinado a pagar. */
  total: number;
  paid: number;
  /** Nunca negativo: pagar a mais não vira crédito, só quita. */
  outstanding: number;
  settled: boolean;
  lastPaymentAt: Date | null;
}

/** Centavos, sempre — dinheiro não carrega resíduo de ponto flutuante. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Juros são SIMPLES e sobre o valor ORIGINAL (não ao mês, não compostos): o
 * combinado da rua é "te devolvo os 5 mil com 10%". Se um dia aparecer juros ao
 * mês, entra como outro campo — não como outra leitura deste.
 */
export function debtInterest(debt: Pick<Debt, "principal" | "interestPercent">): number {
  if (!debt.interestPercent) return 0;
  return round2((debt.principal * debt.interestPercent) / 100);
}

export function debtBalance(
  debt: Pick<Debt, "principal" | "interestPercent" | "payments">,
): DebtBalance {
  const interest = debtInterest(debt);
  const total = round2(debt.principal + interest);
  const paid = round2(debt.payments.reduce((sum, p) => sum + p.amount, 0));
  const outstanding = round2(Math.max(total - paid, 0));
  const lastPaymentAt = debt.payments.reduce<Date | null>(
    (latest, p) => (!latest || p.paidAt > latest ? p.paidAt : latest),
    null,
  );
  return {
    principal: debt.principal,
    interest,
    total,
    paid,
    outstanding,
    // Tolerância de 1 centavo: arredondamento de juros não deixa dívida "viva"
    // por R$ 0,01 depois de o credor dar por quitada.
    settled: outstanding <= 0.01,
    lastPaymentAt,
  };
}

/** Dívida + saldo calculado (o que as telas consomem). */
export interface DebtWithBalance extends Debt {
  balance: DebtBalance;
}

export function withBalance(debt: Debt): DebtWithBalance {
  return { ...debt, balance: debtBalance(debt) };
}

/** Totais da operação: quanto já pegamos, quanto já devolvemos, quanto falta. */
export interface DebtsSummary {
  /** Soma dos valores originais — "quanto a Pista Livre já pegou emprestado". */
  borrowed: number;
  interest: number;
  total: number;
  paid: number;
  outstanding: number;
  count: number;
  openCount: number;
  /** Dívidas em aberto cuja data combinada já passou. */
  overdueCount: number;
  overdueAmount: number;
}

export function summarizeDebts(
  debts: DebtWithBalance[],
  today: Date = new Date(),
): DebtsSummary {
  const summary: DebtsSummary = {
    borrowed: 0,
    interest: 0,
    total: 0,
    paid: 0,
    outstanding: 0,
    count: debts.length,
    openCount: 0,
    overdueCount: 0,
    overdueAmount: 0,
  };
  for (const debt of debts) {
    const b = debt.balance;
    summary.borrowed += b.principal;
    summary.interest += b.interest;
    summary.total += b.total;
    summary.paid += b.paid;
    summary.outstanding += b.outstanding;
    if (!b.settled) {
      summary.openCount += 1;
      if (debt.dueDate && debt.dueDate < today) {
        summary.overdueCount += 1;
        summary.overdueAmount += b.outstanding;
      }
    }
  }
  summary.borrowed = round2(summary.borrowed);
  summary.interest = round2(summary.interest);
  summary.total = round2(summary.total);
  summary.paid = round2(summary.paid);
  summary.outstanding = round2(summary.outstanding);
  summary.overdueAmount = round2(summary.overdueAmount);
  return summary;
}
