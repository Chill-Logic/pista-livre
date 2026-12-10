import { periodOn, segmentOn } from "./rate-segments";
import { isPaymentOpen } from "../payments/overdue";
import { buildRentLedger, type CurrentCycle } from "./rent-ledger";
import { isRentLike, type Payment } from "../payments/payment.entity";
import type { RatePeriod } from "../vehicles/vehicle.entity";
import type { Rental } from "./rental.entity";

const round2 = (n: number) => Math.round(n * 100) / 100;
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
  /** De onde vem o início: à mão, 1ª cobrança de aluguel ou a retirada. */
  fromSource: "MANUAL" | "FIRST_CHARGE" | "HANDOVER";
  /** Recortado por um filtro de período (só a janela, não o contrato todo). */
  filtered: boolean;
  /** Até quando se conta: hoje (Brasília) ou o fim da locação, o que vier antes. */
  through: Date;
  /** Diárias (dias de trecho diário que cobram) devidas no período. */
  billableDays: number;
  /** Dias do período que não cobram, por motivo. */
  skippedWeekdays: number;
  waivedDays: number;
  /** Valor e periodicidade vigentes no último dia do período. */
  rate: number;
  ratePeriod: RatePeriod;
  /** Valor ou periodicidade mudou dentro do período (cada dia contou com o seu). */
  mixedRates: boolean;
  /** Ciclos devidos por periodicidade ("20 diárias", "3 semanas"). */
  cyclesByPeriod: Partial<Record<RatePeriod, number>>;
  /** Ciclo em curso, ainda não devido (fica fora do saldo). */
  current: CurrentCycle | null;
  /** Σ do devido nos ciclos vencidos (cada dia com o valor vigente nele). */
  expected: number;
  /** Soma do valor original das cobranças de aluguel do período. */
  charged: number;
  chargedCount: number;
  /** O que abateu aluguel (sem a multa/juros de semanal/mensal pagos atrasados). */
  paid: number;
  paidCount: number;
  /** Descontos em dinheiro dados no período (contam como pagamento). */
  credits: number;
  creditCount: number;
  /** Cobranças do período ainda em aberto (valor original). */
  open: number;
  openCount: number;
  /** expected − paid − credits: quanto falta pagar do aluguel vencido até aqui. */
  balance: number;
}

/**
 * O que um pagamento abate de aluguel. Na DIÁRIA não existe multa/juros (o
 * valor da diária já embute o atraso), então tudo o que entrou conta — o que
 * passa do valor é adiantamento (R$ 100 hoje + R$ 70 amanhã = duas diárias).
 * Em semanal/mensal a multa é de verdade: pago ATRASADO, o excedente é
 * multa/juros e fica fora (a pergunta é quanto do aluguel está quitado, não
 * quanto entrou no caixa); pago em dia, o excedente é adiantamento.
 */
export function paidTowardRent(rental: Rental, p: Payment & { dueDate: Date }): number {
  // A composição do valor: taxas avulsas somadas (condutor adicional,
  // `feesIncluded`) e multa/juros embutidos (link do saldo devedor,
  // `surchargeIncluded`) não são aluguel — saem primeiro, e a regra de
  // adiantamento vale só sobre a parte de aluguel.
  const fees = p.feesIncluded ?? 0;
  const embedded = p.surchargeIncluded ?? 0;
  const paid = Math.max(0, (p.paidValue ?? p.amount) - fees - embedded);
  const principal = p.amount - fees - embedded;
  // Link do saldo: o valor fecha o saldo; nada do que entrou é adiantamento.
  if (embedded > 0) return Math.min(paid, principal);
  if (periodOn(rental, utcDay(new Date(p.referenceDate ?? p.dueDate))) === "DAILY" || !p.paidAt) {
    return paid;
  }
  const late = utcDay(new Date(p.paidAt)) > utcDay(new Date(p.dueDate));
  return late ? Math.min(paid, principal) : paid;
}

const isPaid = (p: Payment) => p.status === "RECEIVED" || p.status === "CONFIRMED";

/**
 * Cobranças de aluguel do período — pela VIGÊNCIA que pagam (`referenceDate`,
 * quando há) ou pelo vencimento. O mesmo recorte para a conciliação e para o
 * extrato do cliente, senão os dois saldos discordam. A vigência importa na
 * cobrança do saldo devedor: ela vence na validade do link (futuro), mas é
 * referente ao início da conta — pela data de vencimento, um PIX pago hoje só
 * abateria o saldo depois do vencimento.
 */
export function rentChargesInPeriod(
  charges: Payment[],
  from: Date,
  /** null = sem limite (pagamentos de locação encerrada, ver `paymentsThrough`). */
  through: Date | null,
): (Payment & { dueDate: Date })[] {
  return (
    charges.filter(
      // A cobrança do saldo devedor também paga aluguel.
      (c) => isRentLike(c.purpose) && c.dueDate != null,
    ) as (Payment & { dueDate: Date })[]
  ).filter((c) => {
    const d = utcDay(new Date(c.referenceDate ?? c.dueDate));
    return d >= from && (through === null || d <= through);
  });
}

/** Pix registrado na locação (`RentReceipt`), no que importa à conta. */
export interface ReceiptLike {
  amount: number;
  receivedAt: Date;
}

/** O que abateu aluguel: um pagamento de verdade ou um desconto da casa. */
export interface RentPaymentEntry {
  paidAt: Date;
  amount: number;
  kind: "payment" | "credit";
  /** Desconto: o motivo, quando o staff liberou para o cliente ver. */
  label?: string | null;
  /**
   * Vencimento da cobrança que o pagamento quitou — diz a VIGÊNCIA que ele
   * pagava (a semana de 19/10 paga em 25/10 é a de 19/10). Pix avulso e
   * desconto não têm.
   */
  forDate?: Date | null;
  /** Desconto que é o saldo transferido para débito do cliente (aluguel NÃO recebido). */
  debtTransfer?: boolean;
}

/**
 * O que abateu aluguel no período, como chegou: as baixas das cobranças (Asaas
 * e manuais), os pix registrados na locação e os DESCONTOS em dinheiro
 * (`rentCredits`). A baixa que veio da distribuição de um pix
 * (`settledByReceipt`) fica de fora — o pix já está contado, e contar os dois
 * dobraria o valor.
 */
export function paidRentInPeriod(
  rental: Rental,
  charges: Payment[],
  from: Date,
  /** null = sem limite (locação encerrada: o saldo é pago depois do fim). */
  through: Date | null,
  receipts: ReceiptLike[] = [],
): RentPaymentEntry[] {
  const inWindow = (d: Date) => d >= from && (through === null || d <= through);
  const fromCharges = rentChargesInPeriod(charges, from, through)
    .filter((c) => isPaid(c) && !c.settledByReceipt)
    .map((c) => ({
      paidAt: utcDay(new Date(c.paidAt ?? c.dueDate)),
      amount: paidTowardRent(rental, c),
      kind: "payment" as const,
      forDate: utcDay(new Date(c.referenceDate ?? c.dueDate)),
    }));
  const fromReceipts = receipts
    .map((r) => ({
      paidAt: utcDay(new Date(r.receivedAt)),
      amount: r.amount,
      kind: "payment" as const,
    }))
    .filter((r) => inWindow(r.paidAt));
  const fromCredits = rental.rentCredits
    .map((c) => ({
      paidAt: new Date(`${c.date}T00:00:00Z`),
      amount: c.amount,
      kind: "credit" as const,
      label: c.showInReport ? c.reason : null,
      ...(c.debtId ? { debtTransfer: true } : {}),
    }))
    .filter((c) => inWindow(c.paidAt));
  return [...fromCharges, ...fromReceipts, ...fromCredits];
}
const isOpen = (p: Payment) => isPaymentOpen(p);

/**
 * Concilia o ALUGUEL, em qualquer periodicidade: quanto era devido (os ciclos
 * já vencidos, cada dia com o valor vigente nele — ver `buildRentLedger`)
 * contra quanto foi pago. Quanto foi cobrado vem junto como apoio: as
 * cobranças são o meio, podem cair em outro dia ou receber o pagamento de
 * outro ciclo sem que o locatário deva nada. Sem multa/juros.
 */
export function reconcileRent(input: {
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
  const { rental, charges } = input;
  const ledger = buildRentLedger(input);
  if (!ledger) return null;
  const { from, through } = ledger;

  let billableDays = 0;
  let skippedWeekdays = 0;
  let waivedDays = 0;
  let expectedSum = 0;
  const valuesSeen = new Set<string>();
  for (const d of ledger.dueDays) {
    expectedSum += d.accrual;
    if (d.period === "DAILY") {
      if (d.waived) waivedDays += 1;
      else if (d.off) skippedWeekdays += 1;
      else billableDays += 1;
    }
    const seg = segmentOn(rental, d.date);
    valuesSeen.add(`${seg.rate}/${seg.ratePeriod}`);
  }

  const inPeriod = rentChargesInPeriod(charges, from, through);
  // Pagamento depois do fim de uma locação encerrada também abate (ver paymentsThrough).
  const entries = paidRentInPeriod(rental, charges, from, ledger.paymentsThrough, input.receipts);
  const payments = entries.filter((e) => e.kind === "payment");
  const credits = entries.filter((e) => e.kind === "credit");
  const openCharges = inPeriod.filter(isOpen);
  const expected = round2(expectedSum);
  const paid = round2(payments.reduce((s, p) => s + p.amount, 0));
  const credited = round2(credits.reduce((s, c) => s + c.amount, 0));
  const vigente = segmentOn(rental, through);

  return {
    from,
    fromIsManual: ledger.fromIsManual,
    fromSource: ledger.fromSource,
    filtered: ledger.filtered,
    through,
    billableDays,
    skippedWeekdays,
    waivedDays,
    rate: vigente.rate,
    ratePeriod: vigente.ratePeriod,
    mixedRates: valuesSeen.size > 1,
    cyclesByPeriod: ledger.cyclesByPeriod,
    current: ledger.current,
    expected,
    charged: round2(inPeriod.reduce((s, c) => s + c.amount, 0)),
    chargedCount: inPeriod.length,
    paid,
    paidCount: payments.length,
    credits: credited,
    creditCount: credits.length,
    open: round2(openCharges.reduce((s, c) => s + c.amount, 0)),
    openCount: openCharges.length,
    balance: round2(expected - paid - credited),
  };
}
