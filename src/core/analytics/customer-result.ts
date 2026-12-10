import { calendarDateOf, isChargeOverdue, isPaymentOpen } from "../payments/overdue";
/**
 * Finance answers the AI tools hand out READY (the model never adds money):
 * the period summary (billed, received, open, overdue), the delinquency rate
 * and the result per customer ("who gave us the biggest loss").
 *
 * Pure: it gets the numbers already fetched and only classifies and adds them
 * — always in integer cents, so no floating-point residue leaks into a total.
 */

/** Reais → integer cents (rounding the Decimal-turned-number once). */
export const toCents = (reais: number): number => Math.round(reais * 100);
/** Integer cents → reais (2 decimals, exact). */
export const fromCents = (cents: number): number => cents / 100;
/** Sum of amounts in reais, added in cents. */
export function sumMoney(values: readonly number[]): number {
  return fromCents(values.reduce((s, v) => s + toCents(v), 0));
}

/** A charge as these sums need it (amounts in reais). */
export interface ChargeFact {
  customerId: string | null;
  /** PENDING | CONFIRMED | RECEIVED | OVERDUE | REFUNDED | FAILED. */
  status: string;
  /** Original value (principal). */
  amount: number;
  paidValue: number | null;
  /** Calendar date (midnight UTC). */
  dueDate: Date | null;
  paidAt: Date | null;
}

/** Calendar days `YYYY-MM-DD`, both ends included; null = open end. */
export interface DayPeriod {
  from: string | null;
  to: string | null;
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);
function inPeriod(d: Date | null, p: DayPeriod): boolean {
  if (!p.from && !p.to) return true;
  if (!d) return false;
  const key = dayOf(d);
  return (!p.from || key >= p.from) && (!p.to || key <= p.to);
}

const SETTLED = new Set(["RECEIVED", "CONFIRMED"]);
const VOID = new Set(["FAILED", "REFUNDED"]);

/** Open and late — the same rule as the delinquency: OVERDUE, or PENDING due BEFORE today. */
export function isOverdue(c: Pick<ChargeFact, "status" | "dueDate">, today: Date): boolean {
  // `today` here is a calendar date (midnight UTC): the one rule, read as that day.
  return isChargeOverdue(c, calendarDateOf(today));
}

export interface PeriodTotals {
  /** Σ principal of the charges DUE in the period (not voided). */
  billed: number;
  billedCount: number;
  /** Σ paid (paidValue, else principal) of the charges PAID in the period. */
  received: number;
  receivedCount: number;
  /** Σ principal still open, due in the period (late or not). */
  open: number;
  openCount: number;
  /** The late part of `open` (principal, no fine/interest). */
  overdue: number;
  overdueCount: number;
}

/** Billed × received × open × overdue over a period (principal, no multa/juros). */
export function summarizeCharges(
  charges: readonly ChargeFact[],
  period: DayPeriod,
  today: Date,
): PeriodTotals {
  let billed = 0, billedCount = 0, received = 0, receivedCount = 0;
  let open = 0, openCount = 0, overdue = 0, overdueCount = 0;
  for (const c of charges) {
    const due = inPeriod(c.dueDate, period);
    if (due && !VOID.has(c.status)) {
      billed += toCents(c.amount);
      billedCount++;
    }
    if (SETTLED.has(c.status) && inPeriod(c.paidAt, period)) {
      received += toCents(c.paidValue ?? c.amount);
      receivedCount++;
    }
    if (due && isPaymentOpen(c)) {
      open += toCents(c.amount);
      openCount++;
      if (isOverdue(c, today)) {
        overdue += toCents(c.amount);
        overdueCount++;
      }
    }
  }
  return {
    billed: fromCents(billed),
    billedCount,
    received: fromCents(received),
    receivedCount,
    open: fromCents(open),
    openCount,
    overdue: fromCents(overdue),
    overdueCount,
  };
}

/**
 * The gestão's "Taxa de inadimplência" in %: overdue ÷ (overdue + to come
 * due), by amount, 1 decimal (same formula as GET /finance/delinquency).
 */
export function delinquencyRate(overdueAmount: number, pendingAmount: number): number {
  const overdue = toCents(overdueAmount);
  const base = overdue + toCents(pendingAmount);
  return base > 0 ? Math.round((overdue / base) * 1000) / 10 : 0;
}

/** Money tied to a customer (maintenance cost, reimbursement paid…). */
export interface CustomerAmount {
  customerId: string;
  amount: number;
}

export interface CustomerResultInput {
  customers: readonly { id: string; name: string }[];
  /** Charges with the owner already resolved (customerId of the charge or of its rental). */
  charges: readonly ChargeFact[];
  /** Open balance of the customer's own debts (sinistro, avaria…), today. */
  debtBalances: readonly CustomerAmount[];
  /** What WE paid on maintenances of the customer's rentals, in the period. */
  maintenanceCosts: readonly CustomerAmount[];
  /** Reimbursements paid to the customer, in the period. */
  reimbursements: readonly CustomerAmount[];
  period: DayPeriod;
  today: Date;
}

export interface CustomerResultRow {
  customerId: string;
  name: string;
  /** Paid in the period. */
  received: number;
  /** Still open, due in the period and NOT late yet. */
  toComeDue: number;
  /** Open and late, due in the period (principal). */
  overdue: number;
  /** Open balance of the customer's debts (today). */
  debtBalance: number;
  maintenanceCost: number;
  reimbursed: number;
  /**
   * received − maintenanceCost − reimbursed − overdue: what came in, minus
   * what went out, minus the rent that came due and wasn't paid (a customer
   * who uses the bike and never pays is a loss, not zero). The customer's own
   * debts (sinistro, avaria, multa) stay OUT: the repair of a damage is
   * already in maintenanceCost, so counting its debt too would count it twice.
   */
  result: number;
  /** received − maintenanceCost − reimbursed: only the money that moved. */
  cashResult: number;
  /** overdue + debtBalance: what is owed to us and hasn't come in. */
  stillOwed: number;
}

/**
 * Result per customer, WORST first ("quem deu mais prejuízo"): lowest
 * `result`, then most `stillOwed`, then name. Customers with nothing in any column are left out.
 */
export function customerResults(input: CustomerResultInput): CustomerResultRow[] {
  type Acc = {
    received: number; toComeDue: number; overdue: number;
    debtBalance: number; maintenanceCost: number; reimbursed: number;
  };
  const acc = new Map<string, Acc>();
  const get = (id: string) => {
    let a = acc.get(id);
    if (!a) {
      a = { received: 0, toComeDue: 0, overdue: 0, debtBalance: 0, maintenanceCost: 0, reimbursed: 0 };
      acc.set(id, a);
    }
    return a;
  };

  for (const c of input.charges) {
    if (!c.customerId) continue;
    const a = get(c.customerId);
    if (SETTLED.has(c.status) && inPeriod(c.paidAt, input.period)) {
      a.received += toCents(c.paidValue ?? c.amount);
    }
    if (isPaymentOpen(c) && inPeriod(c.dueDate, input.period)) {
      if (isOverdue(c, input.today)) a.overdue += toCents(c.amount);
      else a.toComeDue += toCents(c.amount);
    }
  }
  for (const d of input.debtBalances) get(d.customerId).debtBalance += toCents(d.amount);
  for (const m of input.maintenanceCosts) get(m.customerId).maintenanceCost += toCents(m.amount);
  for (const r of input.reimbursements) get(r.customerId).reimbursed += toCents(r.amount);

  const names = new Map(input.customers.map((c) => [c.id, c.name]));
  const rows: CustomerResultRow[] = [];
  for (const [customerId, a] of acc) {
    if (!names.has(customerId)) continue; // outside the scope (test, excluded…)
    if (Object.values(a).every((v) => v === 0)) continue;
    const cashResult = a.received - a.maintenanceCost - a.reimbursed;
    const result = cashResult - a.overdue;
    const stillOwed = a.overdue + a.debtBalance;
    rows.push({
      customerId,
      name: names.get(customerId)!,
      received: fromCents(a.received),
      toComeDue: fromCents(a.toComeDue),
      overdue: fromCents(a.overdue),
      debtBalance: fromCents(a.debtBalance),
      maintenanceCost: fromCents(a.maintenanceCost),
      reimbursed: fromCents(a.reimbursed),
      result: fromCents(result),
      cashResult: fromCents(cashResult),
      stillOwed: fromCents(stillOwed),
    });
  }
  return rows.sort(
    (x, y) =>
      x.result - y.result ||
      y.stillOwed - x.stillOwed ||
      x.name.localeCompare(y.name, "pt-BR"),
  );
}
