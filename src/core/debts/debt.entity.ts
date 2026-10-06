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

/**
 * Como o % de juros é lido:
 * - TOTAL: uma vez só sobre o valor original ("te devolvo os 5 mil com 10%");
 * - MONTHLY: ao mês, correndo enquanto a dívida não é quitada ("1% ao mês").
 *
 * Nos dois a base é o valor ORIGINAL (juros SIMPLES, não compostos): pagamento
 * parcial abate o saldo, não a base de juros.
 */
export const DEBT_INTEREST_PERIODS = ["TOTAL", "MONTHLY"] as const;
export type DebtInterestPeriod = (typeof DEBT_INTEREST_PERIODS)[number];

/**
 * Um credor da dívida. São N: o empréstimo pode ter vindo de um casal ou de dois
 * sócios. NÃO há rateio — a obrigação é uma só; isto são os nomes por trás dela.
 */
export interface DebtLender {
  id: string;
  type: DebtLenderType;
  /** Elo fino com quem já está na base (null quando type = OTHER). */
  customerId: string | null;
  supplierId: string | null;
  userId: string | null;
  /** Snapshot do nome: a lista não depende do cadastro continuar existindo. */
  name: string;
}

/** "Fulano", "Fulano e Beltrano", "Fulano, Beltrano e Sicrano". */
export function lendersLabel(lenders: Pick<DebtLender, "name">[]): string {
  const names = lenders.map((l) => l.name).filter(Boolean);
  if (names.length === 0) return "Sem credor";
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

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
  /** Quem emprestou (1..N, na ordem em que foram informados). */
  lenders: DebtLender[];
  /** Valor originalmente emprestado. */
  principal: number;
  /** Juros SIMPLES sobre o valor original, em % (null = sem juros). */
  interestPercent: number | null;
  /** Se o % é uma vez só (TOTAL) ou ao mês (MONTHLY). */
  interestPeriod: DebtInterestPeriod;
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
  /** principal + juros: o total a pagar hoje. */
  total: number;
  paid: number;
  /** Nunca negativo: pagar a mais não vira crédito, só quita. */
  outstanding: number;
  settled: boolean;
  lastPaymentAt: Date | null;
  /**
   * Meses que já renderam juros (só em MONTHLY; null nos demais). Congela no dia
   * da quitação — dívida paga não continua rendendo.
   */
  months: number | null;
  /** Até quando os juros correram: a quitação, ou hoje se ainda está aberta. */
  accruedUntil: Date | null;
}

/** Centavos, sempre — dinheiro não carrega resíduo de ponto flutuante. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Soma meses a uma data em UTC, aparando o dia que não existe no mês destino. */
function addMonthsUTC(date: Date, months: number): Date {
  const day = date.getUTCDate();
  const shifted = new Date(date.getTime());
  shifted.setUTCDate(1);
  shifted.setUTCMonth(shifted.getUTCMonth() + months);
  // 31/01 + 1 mês = 28/02 (e não 03/03, que é o que o rollover daria).
  const lastDay = new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 0),
  ).getUTCDate();
  shifted.setUTCDate(Math.min(day, lastDay));
  return shifted;
}

/**
 * Meses corridos entre duas datas, com a sobra proporcional aos dias (pro rata
 * die) — meio mês de atraso cobra meio mês de juros, em vez de pular de 1 para 2
 * no virar do dia. Conta por mês de CALENDÁRIO (01/09 → 01/10 é exatamente 1),
 * não por blocos de 30 dias.
 */
export function elapsedMonths(start: Date, end: Date): number {
  if (end.getTime() <= start.getTime()) return 0;
  let whole =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth());
  if (whole < 0) whole = 0;
  let anniversary = addMonthsUTC(start, whole);
  // O dia do mês pode deixar o aniversário à frente do fim (ex.: dia 20 → 12).
  while (anniversary.getTime() > end.getTime() && whole > 0) {
    whole -= 1;
    anniversary = addMonthsUTC(start, whole);
  }
  const nextAnniversary = addMonthsUTC(start, whole + 1);
  const monthSpan = nextAnniversary.getTime() - anniversary.getTime();
  const fraction =
    monthSpan > 0 ? (end.getTime() - anniversary.getTime()) / monthSpan : 0;
  return whole + Math.max(fraction, 0);
}

type InterestInput = Pick<Debt, "principal" | "interestPercent" | "interestPeriod" | "borrowedAt">;

/**
 * Juros em reais até `until`. TOTAL ignora o tempo (é um acréscimo único);
 * MONTHLY multiplica pelo tempo corrido desde o empréstimo.
 */
export function debtInterest(debt: InterestInput, until: Date): number {
  if (!debt.interestPercent) return 0;
  const rate = (debt.principal * debt.interestPercent) / 100;
  if (debt.interestPeriod !== "MONTHLY") return round2(rate);
  return round2(rate * elapsedMonths(debt.borrowedAt, until));
}

export function debtBalance(
  debt: Pick<Debt, "principal" | "interestPercent" | "interestPeriod" | "borrowedAt" | "payments">,
  reference: Date = new Date(),
): DebtBalance {
  const paid = round2(debt.payments.reduce((sum, p) => sum + p.amount, 0));
  const lastPaymentAt = debt.payments.reduce<Date | null>(
    (latest, p) => (!latest || p.paidAt > latest ? p.paidAt : latest),
    null,
  );
  const monthly = debt.interestPeriod === "MONTHLY" && Boolean(debt.interestPercent);

  // Dívida quitada não continua rendendo: os juros param no dia do pagamento
  // que a quitou. Por isso medimos primeiro ATÉ o último pagamento — se ele já
  // cobriu o total daquele dia, é ali que a conta congela.
  let accruedUntil = reference;
  if (monthly && lastPaymentAt) {
    const atPayment = round2(debt.principal + debtInterest(debt, lastPaymentAt));
    // Tolerância de 1 centavo: arredondamento de juros não deixa dívida "viva"
    // por R$ 0,01 depois de o credor dar por quitada.
    if (paid + 0.01 >= atPayment) accruedUntil = lastPaymentAt;
  }

  const interest = debtInterest(debt, accruedUntil);
  const total = round2(debt.principal + interest);
  const outstanding = round2(Math.max(total - paid, 0));

  return {
    principal: debt.principal,
    interest,
    total,
    paid,
    outstanding,
    settled: outstanding <= 0.01,
    lastPaymentAt,
    months: monthly ? elapsedMonths(debt.borrowedAt, accruedUntil) : null,
    accruedUntil: monthly ? accruedUntil : null,
  };
}

/** Dívida + saldo calculado (o que as telas consomem). */
export interface DebtWithBalance extends Debt {
  balance: DebtBalance;
}

export function withBalance(debt: Debt, reference: Date = new Date()): DebtWithBalance {
  return { ...debt, balance: debtBalance(debt, reference) };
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
