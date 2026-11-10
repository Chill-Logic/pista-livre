/**
 * Débito da empresa: dinheiro que a locadora TOMOU emprestado. É o espelho do
 * Payment (lá nós cobramos; aqui nós devemos) e vive inteiro no nosso banco —
 * nenhum gateway conhece estes valores.
 *
 * O saldo NUNCA é persistido: deriva de principal + juros − soma dos pagamentos,
 * para não existirem duas verdades sobre quanto ainda falta pagar.
 */

/**
 * A NATUREZA da dívida — rótulo, e só. Três coisas que parecem uma e não são:
 * `kind` diz o QUE é, `vehicleId` diz DE QUEM é, `countsAsCost` diz se PESA na
 * conta. Dívida de veículo nem sempre é financiamento (pode ser o empréstimo
 * que pagou o conserto dele), e financiamento nem sempre deve entrar no custo.
 */
export const DEBT_KINDS = ["LOAN", "FINANCING", "OTHER"] as const;
export type DebtKind = (typeof DEBT_KINDS)[number];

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
 * - MONTHLY: ao mês, correndo enquanto a dívida não é quitada ("1% ao mês");
 * - YEARLY: ao ano, idem ("12% ao ano").
 *
 * O tempo SEMPRE conta a partir da data do empréstimo (`borrowedAt`) — é a única
 * referência que não muda quando se paga um pedaço.
 */
export const DEBT_INTEREST_PERIODS = ["TOTAL", "MONTHLY", "YEARLY"] as const;
export type DebtInterestPeriod = (typeof DEBT_INTEREST_PERIODS)[number];

/**
 * Como os juros acumulam no tempo (irrelevante em TOTAL, que é um acréscimo
 * único):
 * - SIMPLE: sempre sobre o valor ORIGINAL (principal × taxa × tempo);
 * - COMPOUND: sobre o saldo acumulado — juros sobre juros
 *   (principal × ((1+taxa)^tempo − 1)).
 *
 * Em nenhum dos dois o pagamento parcial muda a base: ele abate o saldo devedor,
 * e os juros seguem medidos do valor original (é o combinado da rua).
 */
export const DEBT_INTEREST_MODES = ["SIMPLE", "COMPOUND"] as const;
export type DebtInterestMode = (typeof DEBT_INTEREST_MODES)[number];

/**
 * Sobre o que os juros incidem:
 * - PRINCIPAL: o valor ORIGINALMENTE emprestado, do começo ao fim — pagar um
 *   pedaço abate o saldo devedor, mas não o que rende juros (é o combinado
 *   informal: "te devolvo os 10 mil com 10%");
 * - OUTSTANDING: o SALDO DEVEDOR — cada pagamento reduz o que rende juros daí
 *   em diante, como num financiamento. O pagamento quita primeiro os juros já
 *   corridos e só o que sobra amortiza.
 *
 * Irrelevante em TOTAL (acréscimo único, sem tempo).
 */
export const DEBT_INTEREST_BASES = ["PRINCIPAL", "OUTSTANDING"] as const;
export type DebtInterestBase = (typeof DEBT_INTEREST_BASES)[number];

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
  /** Dinheiro que SAIU do caixa neste lançamento. */
  amount: number;
  /**
   * Quanto do `amount` foi multa/juros do atraso. Saiu do caixa, mas NÃO abate
   * a dívida — é taxa, não amortização. Sem isto, pagar R$ 900 numa parcela de
   * R$ 876,20 por causa de multa derrubaria o saldo em R$ 900.
   */
  surcharge: number;
  /** Desconto obtido do credor: abate a dívida SEM ter saído do caixa. */
  discount: number;
  /** Código de barras (44 dígitos) do boleto pago, quando houve um. */
  barcode: string | null;
  paidAt: Date;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: Date;
}

/**
 * Quanto DA DÍVIDA este pagamento abateu — o que vale para o saldo, e não o
 * que saiu do caixa: a multa/juros não amortiza nada, o desconto amortiza sem
 * dinheiro. Pagamento antigo (sem os dois) devolve o próprio valor.
 */
export function paymentAmortization(
  payment: Pick<DebtPayment, "amount" | "surcharge" | "discount">,
): number {
  return round2(
    payment.amount - (payment.surcharge ?? 0) + (payment.discount ?? 0),
  );
}

export interface Debt {
  id: string;
  companyId: string | null;
  /** Quem emprestou (1..N, na ordem em que foram informados). */
  lenders: DebtLender[];
  /** Que natureza tem (rótulo) — não infere dono nem custo. */
  kind: DebtKind;
  /** A que veículo se refere (null = dívida da empresa). Só atribuição. */
  vehicleId: string | null;
  /**
   * Se a parcela entra no custo mensal da projeção e do relatório. É decisão
   * explícita de quem cadastra: empréstimo de capital de giro pode não ser
   * custo da operação, e financiamento de banco quase sempre é. Depende de
   * haver plano (`dueDate`) — sem quando, não há valor mensal.
   */
  countsAsCost: boolean;
  /** Valor originalmente emprestado. */
  principal: number;
  /** Juros SIMPLES sobre o valor original, em % (null = sem juros). */
  interestPercent: number | null;
  /** Se o % é uma vez só (TOTAL), ao mês (MONTHLY) ou ao ano (YEARLY). */
  interestPeriod: DebtInterestPeriod;
  /** Juros simples ou compostos (só muda algo quando o % é por período). */
  interestMode: DebtInterestMode;
  /** Se incidem sobre o valor emprestado ou sobre o saldo devedor. */
  interestBase: DebtInterestBase;
  borrowedAt: Date;
  /** Quando foi combinado pagar — com parcelamento, é a 1ª parcela. */
  dueDate: Date | null;
  /** Em quantas parcelas foi combinado pagar (1 = à vista). */
  installments: number;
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
  /** Quanto da DÍVIDA já foi abatido (sem a multa, com o desconto). */
  paid: number;
  /** Dinheiro que saiu do caixa (com a multa, sem o desconto). */
  disbursed: number;
  /** Multa/juros pagos ao credor — saiu do caixa e não abateu nada. */
  surcharge: number;
  /** Descontos obtidos — abateram sem dinheiro sair. */
  discount: number;
  /** Nunca negativo: pagar a mais não vira crédito, só quita. */
  outstanding: number;
  settled: boolean;
  lastPaymentAt: Date | null;
  /**
   * Períodos que já renderam juros, na unidade da própria dívida (meses em
   * MONTHLY, anos em YEARLY; null em TOTAL). Congela no dia da quitação —
   * dívida paga não continua rendendo.
   */
  elapsedPeriods: number | null;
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

/** Juros que correm no tempo (TOTAL é acréscimo único, não acumula). */
export function isRecurringInterest(
  debt: Pick<Debt, "interestPercent" | "interestPeriod">,
): boolean {
  return Boolean(debt.interestPercent) && debt.interestPeriod !== "TOTAL";
}

type InterestInput = Pick<
  Debt,
  | "principal"
  | "interestPercent"
  | "interestPeriod"
  | "interestMode"
  | "interestBase"
  | "borrowedAt"
> & {
  /** Só a base OUTSTANDING os usa (eles movem o que rende juros). */
  payments?: Pick<DebtPayment, "amount" | "paidAt" | "surcharge" | "discount">[];
};

/**
 * Quantos períodos da dívida já correram DESDE O EMPRÉSTIMO até `until` — meses
 * em MONTHLY, anos em YEARLY (o ano é medido em meses ÷ 12, então 30/04 → 30/10
 * é meio ano, não "0 anos"). TOTAL não conta tempo.
 */
export function elapsedPeriods(debt: InterestInput, until: Date): number {
  if (debt.interestPeriod === "TOTAL") return 0;
  const months = elapsedMonths(debt.borrowedAt, until);
  return debt.interestPeriod === "YEARLY" ? months / 12 : months;
}

/** Quanto rende uma base por `periods` períodos, simples ou composto. */
function accrue(
  base: number,
  rate: number,
  periods: number,
  mode: DebtInterestMode,
): number {
  if (base <= 0 || periods <= 0) return 0;
  return mode === "COMPOUND"
    ? base * (Math.pow(1 + rate, periods) - 1)
    : base * rate * periods;
}

/**
 * Juros em reais até `until`. TOTAL ignora o tempo (acréscimo único); MONTHLY e
 * YEARLY correm desde a data do empréstimo, pro rata die.
 *
 * Base PRINCIPAL: a conta é fechada — tempo × taxa sobre o valor emprestado.
 * Base OUTSTANDING: a linha do tempo é percorrida de pagamento em pagamento,
 * porque cada um muda o que rende daí em diante. Cada pagamento quita primeiro
 * os juros já corridos e só o que sobra amortiza (ordem padrão de um
 * financiamento); no modo composto, o que ainda não foi pago volta para a base.
 */
export function debtInterest(debt: InterestInput, until: Date): number {
  if (!debt.interestPercent) return 0;
  const rate = debt.interestPercent / 100;
  if (debt.interestPeriod === "TOTAL") return round2(debt.principal * rate);

  if (debt.interestBase !== "OUTSTANDING") {
    return round2(
      accrue(debt.principal, rate, elapsedPeriods(debt, until), debt.interestMode),
    );
  }

  const events = (debt.payments ?? [])
    .filter((p) => p.paidAt.getTime() < until.getTime())
    .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());

  const periodsBetween = (from: Date, to: Date): number =>
    elapsedPeriods({ ...debt, borrowedAt: from }, to);

  let cursor = debt.borrowedAt;
  let principalLeft = debt.principal;
  let unpaidInterest = 0;
  let total = 0;

  const advance = (to: Date) => {
    const base =
      debt.interestMode === "COMPOUND"
        ? principalLeft + unpaidInterest // juros sobre juros: o saldo inteiro
        : principalLeft;
    const added = accrue(base, rate, periodsBetween(cursor, to), debt.interestMode);
    unpaidInterest += added;
    total += added;
    cursor = to;
  };

  for (const payment of events) {
    // Pagamento anterior ao empréstimo (retroativo torto) não anda no tempo.
    const at =
      payment.paidAt.getTime() > cursor.getTime() ? payment.paidAt : cursor;
    advance(at);
    // O que move o saldo é o abatimento: a multa paga ao credor não amortiza
    // nada e, portanto, não reduz o que rende juros daqui para a frente.
    const amortized = paymentAmortization({
      amount: payment.amount,
      surcharge: payment.surcharge ?? 0,
      discount: payment.discount ?? 0,
    });
    const towardsInterest = Math.min(amortized, unpaidInterest);
    unpaidInterest -= towardsInterest;
    principalLeft = Math.max(principalLeft - (amortized - towardsInterest), 0);
  }
  advance(until);

  return round2(total);
}

export function debtBalance(
  debt: Pick<
    Debt,
    | "principal"
    | "interestPercent"
    | "interestPeriod"
    | "interestMode"
    | "interestBase"
    | "borrowedAt"
    | "payments"
  >,
  reference: Date = new Date(),
): DebtBalance {
  // O saldo anda pelo ABATIMENTO, não pelo desembolso.
  const paid = round2(
    debt.payments.reduce((sum, p) => sum + paymentAmortization(p), 0),
  );
  const disbursed = round2(debt.payments.reduce((sum, p) => sum + p.amount, 0));
  const surcharge = round2(
    debt.payments.reduce((sum, p) => sum + (p.surcharge ?? 0), 0),
  );
  const discount = round2(
    debt.payments.reduce((sum, p) => sum + (p.discount ?? 0), 0),
  );
  const lastPaymentAt = debt.payments.reduce<Date | null>(
    (latest, p) => (!latest || p.paidAt > latest ? p.paidAt : latest),
    null,
  );
  const recurring = isRecurringInterest(debt);

  // Dívida quitada não continua rendendo: os juros param no dia do pagamento
  // que a quitou. Por isso medimos primeiro ATÉ o último pagamento — se ele já
  // cobriu o total daquele dia, é ali que a conta congela.
  let accruedUntil = reference;
  if (recurring && lastPaymentAt) {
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
    disbursed,
    surcharge,
    discount,
    outstanding,
    settled: outstanding <= 0.01,
    lastPaymentAt,
    elapsedPeriods: recurring ? elapsedPeriods(debt, accruedUntil) : null,
    accruedUntil: recurring ? accruedUntil : null,
  };
}

/** Uma parcela do combinado — PLANO, não lançamento: o pagamento de verdade
 *  continua sendo `DebtPayment`, e é ele que marca a parcela como paga. */
export interface DebtInstallment {
  number: number;
  dueDate: Date;
  amount: number;
  /** Quanto dos pagamentos já feitos cobre esta parcela. */
  paid: number;
  status: "PAID" | "PARTIAL" | "OVERDUE" | "OPEN";
}

/**
 * O combinado em parcelas: o total dividido por N, a 1ª no próprio dia
 * combinado (`dueDate`) e as demais de mês em mês. Os pagamentos reais são
 * distribuídos em cascata (o 1º cobre a 1ª parcela, o que sobrar vai para a
 * seguinte), então a parcela fica paga quando o dinheiro chega — não importa em
 * quantos pedaços ele veio.
 *
 * É DERIVADO: nada de parcela guardada no banco que possa discordar do saldo.
 * Com juros correndo, o valor é o de hoje (o total sobe até a quitação).
 */
export function debtInstallments(
  debt: Pick<Debt, "dueDate" | "installments">,
  balance: Pick<DebtBalance, "total" | "paid">,
  today: Date = new Date(),
): DebtInstallment[] {
  const count = Math.max(1, Math.trunc(debt.installments || 1));
  if (!debt.dueDate || count < 1) return [];

  const share = round2(balance.total / count);
  let remainingPaid = balance.paid;
  const out: DebtInstallment[] = [];

  for (let i = 0; i < count; i++) {
    // A última absorve o centavo que a divisão deixou para trás.
    const amount =
      i === count - 1 ? round2(balance.total - share * (count - 1)) : share;
    const paid = round2(Math.min(remainingPaid, amount));
    remainingPaid = round2(Math.max(remainingPaid - paid, 0));
    const dueDate = addMonthsUTC(debt.dueDate, i);
    const settled = paid + 0.01 >= amount;

    out.push({
      number: i + 1,
      dueDate,
      amount,
      paid,
      status: settled
        ? "PAID"
        : dueDate.getTime() < today.getTime()
          ? "OVERDUE"
          : paid > 0
            ? "PARTIAL"
            : "OPEN",
    });
  }
  return out;
}

/** O que os pagamentos deixaram em UMA parcela do plano. */
export interface InstallmentPayment {
  /** Dinheiro que saiu do caixa por ela (com a multa/juros). */
  disbursed: number;
  /** A parte de `disbursed` que foi multa/juros. */
  surcharge: number;
  /** O último pagamento que a tocou (o que a quitou, quando quitada). */
  paidAt: Date | null;
}

/**
 * Reparte os pagamentos pelas parcelas na MESMA regra do plano: cada um abate
 * da mais antiga em aberto para a frente. O dinheiro que amortizou acompanha o
 * abatimento (proporcional, quando um pagamento cobre duas parcelas); a
 * multa/juros fica na primeira parcela que o pagamento tocou — é o atraso
 * dela. O que passa do plano (pagar a mais) não vai para parcela nenhuma.
 */
export function installmentPayments(
  plan: Pick<DebtInstallment, "amount">[],
  payments: Pick<
    DebtPayment,
    "amount" | "surcharge" | "discount" | "paidAt" | "createdAt"
  >[],
): InstallmentPayment[] {
  const out: InstallmentPayment[] = plan.map(() => ({
    disbursed: 0,
    surcharge: 0,
    paidAt: null,
  }));
  const left = plan.map((p) => p.amount);
  const ordered = [...payments].sort(
    (a, b) =>
      a.paidAt.getTime() - b.paidAt.getTime() ||
      a.createdAt.getTime() - b.createdAt.getTime(),
  );
  let index = 0;
  for (const payment of ordered) {
    while (index < plan.length && left[index] < 0.01) index++;
    if (index >= plan.length) break;
    const surcharge = payment.surcharge ?? 0;
    const amortization = paymentAmortization(payment);
    const cash = round2(payment.amount - surcharge);
    const first = out[index];
    first.surcharge = round2(first.surcharge + surcharge);
    first.disbursed = round2(first.disbursed + surcharge);
    first.paidAt = payment.paidAt;

    let remaining = amortization;
    let cashLeft = cash;
    let i = index;
    while (remaining >= 0.01 && i < plan.length) {
      const portion = round2(Math.min(remaining, left[i]));
      remaining = round2(remaining - portion);
      // O último pedaço leva o resto do dinheiro (sem perder centavo).
      const share =
        remaining < 0.01 || i === plan.length - 1
          ? cashLeft
          : round2((cash * portion) / amortization);
      cashLeft = round2(cashLeft - share);
      left[i] = round2(left[i] - portion);
      out[i].disbursed = round2(out[i].disbursed + share);
      out[i].paidAt = payment.paidAt;
      if (left[i] < 0.01) i++;
    }
  }
  return out;
}

/** A próxima parcela em aberto (ou a data combinada, quando é à vista). */
export function nextDueDate(
  debt: Pick<Debt, "dueDate" | "installments">,
  balance: Pick<DebtBalance, "total" | "paid">,
  today: Date = new Date(),
): Date | null {
  if (!debt.dueDate) return null;
  if (debt.installments <= 1) return debt.dueDate;
  const open = debtInstallments(debt, balance, today).find(
    (i) => i.status !== "PAID",
  );
  return open?.dueDate ?? null;
}

/**
 * O desembolso MENSAL do plano: o total dividido pelas parcelas. É o número que
 * a projeção soma como custo do mês — e, num financiamento cadastrado com a
 * parcela fechada do carnê (principal = parcela × N, sem juros no sistema), ele
 * devolve exatamente a parcela que o banco cobra.
 */
export function debtMonthlyCost(
  debt: Pick<Debt, "dueDate" | "installments">,
  balance: Pick<DebtBalance, "total">,
): number {
  if (!debt.dueDate) return 0; // sem data combinada não há plano mensal
  const count = Math.max(1, Math.trunc(debt.installments || 1));
  return round2(balance.total / count);
}

/**
 * Quantas parcelas ainda vão sair do caixa a partir de hoje — é com isto que a
 * projeção para de cobrar a parcela depois que o financiamento acaba.
 *
 * Mede pela DATA (as que ainda não venceram), não pelo livro-razão: assim o
 * número está certo mesmo que ninguém lance um pagamento sequer, e não envelhece
 * sozinho como um campo digitado. O ledger entra só como TETO — quem pagou
 * adiantado não segue devendo a parcela no papel.
 */
export function debtRemainingInstallments(
  debt: Pick<Debt, "dueDate" | "installments">,
  balance: Pick<DebtBalance, "total" | "paid" | "settled">,
  today: Date = new Date(),
): number {
  if (balance.settled) return 0;
  const parcels = debtInstallments(debt, balance, today);
  if (parcels.length === 0) return 0;
  const future = parcels.filter(
    (p) => p.dueDate.getTime() >= today.getTime(),
  ).length;
  const unpaid = parcels.filter((p) => p.status !== "PAID").length;
  return Math.min(future, unpaid);
}

/** Os boletos já pagos nesta dívida — a tela avisa na hora de colar um deles. */
export function paidBarcodes(debt: Pick<Debt, "payments">): string[] {
  return debt.payments
    .map((p) => p.barcode)
    .filter((code): code is string => Boolean(code));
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
      // Parcelado: o que vence é a próxima parcela em aberto, não o fim do
      // plano — uma parcela atrasada já é dívida vencida.
      const due = nextDueDate(debt, b, today);
      if (due && due < today) {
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
