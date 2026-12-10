import {
  computeMonth,
  firstMonthIndex,
  monthLabelOf,
  monthOfIndex,
  monthStatement,
  payoutMonthIndex,
  type PartnerPayoutStatement,
  type PayoutAdjustment,
  type PayoutAdjustmentItem,
  type PayoutInput,
} from "./partner-payout";

type ChargeFacts = Omit<PayoutAdjustmentItem, "amount" | "days"> & { value: number; days: number };

/** Every charge of a month's statement by key, with its gross value (FIXED) and counted days. */
function chargesOf(s: Pick<PartnerPayoutStatement, "vehicles">): Map<string, ChargeFacts> | null {
  const out = new Map<string, ChargeFacts>();
  let any = false;
  for (const v of s.vehicles) {
    for (const r of v.rentals) {
      if (!r.charges) continue;
      any = true;
      for (const c of r.charges) {
        const start = new Date(c.start);
        const key = `${r.rentalId}|${start.toISOString().slice(0, 10)}`;
        out.set(key, {
          key,
          vehicle: `${v.label} · ${v.plate}`,
          code: r.code,
          customerName: r.customerName,
          start,
          end: new Date(c.end),
          paidAt: c.paidAt ? new Date(c.paidAt) : null,
          value: c.value,
          days: c.countedDays,
        });
      }
    }
  }
  return any ? out : null;
}

/**
 * The charges behind a closed month's change: today's charges against the
 * frozen ones (or, on a snapshot from before 1.91.0, the charges paid after
 * the closing), minus what earlier adjustments already brought.
 */
function adjustmentItems(
  live: Pick<PartnerPayoutStatement, "vehicles">,
  frozen: PartnerPayoutStatement,
  closedAt: Date,
  feeFactor: number,
  absorbed: Map<string, number>,
): PayoutAdjustmentItem[] {
  const now = chargesOf(live);
  if (!now) return [];
  const before = chargesOf(frozen);
  const keys = new Set([...now.keys(), ...(before?.keys() ?? [])]);
  const items: PayoutAdjustmentItem[] = [];
  for (const key of keys) {
    const a = now.get(key);
    const b = before?.get(key);
    let value: number;
    let days: number;
    if (before) {
      value = (a?.value ?? 0) - (b?.value ?? 0);
      days = (a?.days ?? 0) - (b?.days ?? 0);
    } else {
      if (!a?.paidAt || a.paidAt <= closedAt) continue;
      value = a.value;
      days = a.days;
    }
    const amount = cents(value * feeFactor - (absorbed.get(key) ?? 0));
    if (Math.abs(amount) <= CENT) continue;
    const facts = (a ?? b)!;
    items.push({ key, vehicle: facts.vehicle, code: facts.code, customerName: facts.customerName, start: facts.start, end: facts.end, paidAt: a?.paidAt ?? null, days, amount });
  }
  return items.sort((x, y) => (x.start?.getTime() ?? 0) - (y.start?.getTime() ?? 0));
}

/**
 * The partner's ACCOUNT on a contract (10/12/2026, asked by the owner: "eu
 * mesmo enquanto admin fico confuso, quem dirá ele"): every month from the
 * contract's start, what it pays (the payout statement), what was paid by
 * the company (outside the system: we only record it) and what is still open.
 *
 * Rules (owner's decisions):
 * - a payment is recorded with the month it refers to, and CLOSES (freezes)
 *   every ended month up to it: the number the partner saw never changes;
 * - closed months are always a PREFIX of the chain (a payment closes all the
 *   ended months up to its reference), so "the first open month" is unique;
 * - a closed month recomputed today may differ (a settlement corrected later):
 *   the difference goes, as an "Ajuste de <mês>", into the first open month,
 *   never into the closed one;
 * - payments pay the months oldest first (FIFO); what passes all ended months
 *   is credit for the next ones;
 * - the month that is still running has no payout yet (it grows until it ends).
 * Pure and tested; the source (infra) loads closings and payments.
 */

export interface PayoutClosingRecord {
  year: number;
  month: number;
  /** The month's statement as it was when it closed. */
  statement: PartnerPayoutStatement;
  /** Vehicles' net at closing (before adjustments and carried balance). */
  base: number;
  adjustments: { year: number; month: number; amount: number }[];
  carryIn: number;
  payout: number;
  carryOut: number;
  paymentId: string;
  closedAt: Date;
}

export interface PayoutPaymentRecord {
  id: string;
  /** Calendar day (midnight UTC). */
  paidAt: Date;
  amount: number;
  referenceYear: number;
  referenceMonth: number;
  notes: string | null;
  createdAt: Date;
}

export interface AccountInput extends Omit<PayoutInput, "year" | "month"> {
  closings: PayoutClosingRecord[];
  payments: PayoutPaymentRecord[];
  /** Day of the month the payout is due (monthly), null = not set. */
  payoutDay: number | null;
  payoutFrequency: "MONTHLY" | "WEEKLY" | "BIWEEKLY" | string;
}

/**
 * RUNNING: the month is still going (no payout yet); NO_PAYOUT: ended with
 * nothing to pay; OPEN / PARTIAL / PAID: by what was paid of it.
 */
export type AccountMonthStatus = "RUNNING" | "NO_PAYOUT" | "OPEN" | "PARTIAL" | "PAID";

export interface AccountAllocation {
  paymentId: string;
  paidAt: Date;
  /** The piece of the payment that went to this month. */
  amount: number;
  /** The whole payment. */
  total: number;
}

export interface AccountMonth {
  year: number;
  month: number;
  monthLabel: string;
  /** Frozen by a payment (the statement is the one from the closing). */
  closed: boolean;
  closedAt: Date | null;
  statement: PartnerPayoutStatement;
  /** What the month pays (0 while running). */
  payout: number;
  paid: number;
  missing: number;
  status: AccountMonthStatus;
  /** When the payout is due (monthly contracts with a day), else null. */
  dueDate: Date | null;
  /** Open (or partly paid) past its due date. */
  overdue: boolean;
  allocations: AccountAllocation[];
}

export interface AccountPayment extends PayoutPaymentRecord {
  referenceLabel: string;
  /** The months it paid, oldest first; what's left is credit. */
  allocations: { year: number; month: number; monthLabel: string; amount: number }[];
  credit: number;
  /** Months this payment closed. */
  closedMonths: { year: number; month: number }[];
}

export interface PartnerAccount {
  /** Oldest first. */
  months: AccountMonth[];
  payments: AccountPayment[];
  totals: {
    /** Sum of the payouts of ended months. */
    payout: number;
    paid: number;
    /** What the company still owes (0 when ahead). */
    balance: number;
    /** Paid beyond every ended month (goes to the next ones). */
    credit: number;
    /** Open months (with something missing). */
    openMonths: number;
    overdueMonths: number;
  };
  /** First month that can still be closed by a payment (ended and open), or null. */
  firstOpenMonth: { year: number; month: number } | null;
}

const CENT = 0.005;
const cents = (n: number) => Math.round(n * 100) / 100;
const monthIndex = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();

/** The payout day of the month AFTER the given one (clamped to its length). */
export function payoutDueDate(year: number, month: number, payoutDay: number | null): Date | null {
  if (!payoutDay) return null;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(payoutDay, last)));
}

/** The last month the account shows: today's, or the contract's end if earlier (never before a closing). */
function lastMonthIndex(input: AccountInput): number {
  const today = monthIndex(input.today);
  const end = input.terms.endDate ? monthIndex(new Date(`${input.terms.endDate}T00:00:00Z`)) : null;
  const lastClosed = Math.max(-1, ...input.closings.map((c) => payoutMonthIndex(c.year, c.month)));
  return Math.max(end != null ? Math.min(today, end) : today, lastClosed);
}

export function partnerAccount(input: AccountInput): PartnerAccount {
  const first = firstMonthIndex(input.terms);
  const last = lastMonthIndex(input);
  const todayIdx = monthIndex(input.today);
  const closings = new Map(input.closings.map((c) => [payoutMonthIndex(c.year, c.month), c]));

  // What each closed month's adjustments already absorbed, per month (and per charge).
  const absorbed = new Map<number, number>();
  const absorbedItems = new Map<number, Map<string, number>>();
  for (const c of input.closings) {
    for (const a of c.adjustments) {
      const k = payoutMonthIndex(a.year, a.month);
      absorbed.set(k, (absorbed.get(k) ?? 0) + a.amount);
    }
    for (const a of c.statement.adjustments ?? []) {
      const k = payoutMonthIndex(a.year, a.month);
      const byKey = absorbedItems.get(k) ?? new Map<string, number>();
      for (const it of a.items ?? []) byKey.set(it.key, (byKey.get(it.key) ?? 0) + it.amount);
      absorbedItems.set(k, byKey);
    }
  }
  const feeFactor = input.terms.payoutMode === "FIXED" ? 1 - Math.max(0, input.terms.adminFeePercent ?? 0) / 100 : 0;
  const driftItems = new Map<number, PayoutAdjustmentItem[]>();

  const months: AccountMonth[] = [];
  const drift = new Map<number, number>(); // closed month → live − frozen base
  let carry = 0;
  let firstOpenSeen = false;
  for (let idx = first; idx <= last; idx++) {
    const { year, month } = monthOfIndex(idx);
    const live = computeMonth(input, idx);
    const closing = closings.get(idx);
    let statement: PartnerPayoutStatement;
    if (closing) {
      statement = closing.statement;
      drift.set(idx, cents(live.subtotal - closing.base));
      // Per charge only on the day-by-day rule (statements before the cash rule).
      if (feeFactor > 0 && !live.vehicles.some((v) => v.cash)) driftItems.set(idx, adjustmentItems(live, closing.statement, closing.closedAt, feeFactor, absorbedItems.get(idx) ?? new Map()));
      carry = closing.carryOut;
    } else {
      const adjustments: PayoutAdjustment[] = [];
      if (!firstOpenSeen) {
        for (const [m, d] of [...drift.entries()].sort((a, b) => a[0] - b[0])) {
          const amount = cents(d - (absorbed.get(m) ?? 0));
          if (Math.abs(amount) <= CENT) continue;
          const items = [...(driftItems.get(m) ?? [])];
          const rest = cents(amount - items.reduce((s, it) => s + it.amount, 0));
          if (items.length && Math.abs(rest) > CENT) {
            items.push({ key: "other", vehicle: null, code: null, customerName: null, start: null, end: null, paidAt: null, days: 0, amount: rest });
          }
          adjustments.push({ ...monthOfIndex(m), monthLabel: monthLabelOf(monthOfIndex(m).year, monthOfIndex(m).month), amount, ...(items.length ? { items } : {}) });
        }
      }
      firstOpenSeen = true;
      statement = monthStatement(input, year, month, { carryIn: carry, adjustments }, live);
      carry = idx >= todayIdx ? carry : statement.totals.carryOut;
    }
    const running = idx >= todayIdx && !closing;
    const due = input.payoutFrequency === "MONTHLY" ? payoutDueDate(year, month, input.payoutDay) : null;
    months.push({
      year,
      month,
      monthLabel: statement.monthLabel,
      closed: Boolean(closing),
      closedAt: closing?.closedAt ?? null,
      statement,
      payout: running ? 0 : statement.totals.payout,
      paid: 0,
      missing: 0,
      status: running ? "RUNNING" : "OPEN",
      dueDate: due,
      overdue: false,
      allocations: [],
    });
  }

  // Payments, oldest first, pay the ended months oldest first.
  const payments = [...input.payments].sort(
    (a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const payable = months.filter((m) => m.status !== "RUNNING" && m.payout > CENT);
  let cursor = 0;
  const accountPayments: AccountPayment[] = [];
  for (const p of payments) {
    let left = p.amount;
    const allocations: AccountPayment["allocations"] = [];
    while (left > CENT && cursor < payable.length) {
      const m = payable[cursor];
      const take = cents(Math.min(left, m.payout - m.paid));
      if (take > CENT) {
        m.paid = cents(m.paid + take);
        m.allocations.push({ paymentId: p.id, paidAt: p.paidAt, amount: take, total: p.amount });
        allocations.push({ year: m.year, month: m.month, monthLabel: m.monthLabel, amount: take });
        left = cents(left - take);
      }
      if (m.payout - m.paid <= CENT) cursor += 1;
    }
    accountPayments.push({
      ...p,
      referenceLabel: monthLabelOf(p.referenceYear, p.referenceMonth),
      allocations,
      credit: Math.max(0, cents(left)),
      closedMonths: input.closings
        .filter((c) => c.paymentId === p.id)
        .map((c) => ({ year: c.year, month: c.month }))
        .sort((a, b) => payoutMonthIndex(a.year, a.month) - payoutMonthIndex(b.year, b.month)),
    });
  }

  for (const m of months) {
    if (m.status === "RUNNING") continue;
    m.missing = Math.max(0, cents(m.payout - m.paid));
    m.status = m.payout <= CENT ? "NO_PAYOUT" : m.missing <= CENT ? "PAID" : m.paid > CENT ? "PARTIAL" : "OPEN";
    m.overdue = (m.status === "OPEN" || m.status === "PARTIAL") && m.dueDate != null && input.today > m.dueDate;
  }

  const ended = months.filter((m) => m.status !== "RUNNING");
  const totalPayout = cents(ended.reduce((s, m) => s + m.payout, 0));
  const totalPaid = cents(payments.reduce((s, p) => s + p.amount, 0));
  const firstOpen = months.find((m) => !m.closed && m.status !== "RUNNING");
  return {
    months,
    payments: accountPayments,
    totals: {
      payout: totalPayout,
      paid: totalPaid,
      balance: Math.max(0, cents(totalPayout - totalPaid)),
      credit: Math.max(0, cents(totalPaid - totalPayout)),
      openMonths: ended.filter((m) => m.status === "OPEN" || m.status === "PARTIAL").length,
      overdueMonths: ended.filter((m) => m.overdue).length,
    },
    firstOpenMonth: firstOpen ? { year: firstOpen.year, month: firstOpen.month } : null,
  };
}

export interface NewClosing {
  year: number;
  month: number;
  statement: PartnerPayoutStatement;
  base: number;
  adjustments: { year: number; month: number; amount: number }[];
  carryIn: number;
  payout: number;
  carryOut: number;
}

/**
 * A payment referring to `year`/`month`: checks it can be recorded and returns
 * the months it closes (the ended, still open months up to the reference, as
 * the account shows them now). Throws a message in Portuguese when it can't.
 */
export function planPayment(
  account: PartnerAccount,
  input: { year: number; month: number; amount: number; paidAt: Date; today: Date },
): NewClosing[] {
  const ref = payoutMonthIndex(input.year, input.month);
  const todayIdx = monthIndex(input.today);
  if (!(input.amount > 0)) throw new Error("Informe o valor pago.");
  if (input.paidAt > input.today) throw new Error("A data do pagamento não pode ser no futuro.");
  const months = account.months;
  if (!months.length || ref < payoutMonthIndex(months[0].year, months[0].month)) {
    throw new Error("O mês de referência é anterior ao contrato.");
  }
  if (ref >= todayIdx) throw new Error("Só dá para registrar o repasse de um mês que já terminou.");
  return months
    .filter((m) => !m.closed && payoutMonthIndex(m.year, m.month) <= ref)
    .map((m) => ({
      year: m.year,
      month: m.month,
      statement: m.statement,
      base: m.statement.totals.subtotal,
      adjustments: m.statement.adjustments.map((a) => ({ year: a.year, month: a.month, amount: a.amount })),
      carryIn: m.statement.totals.carryIn,
      payout: m.statement.totals.payout,
      carryOut: m.statement.totals.carryOut,
    }));
}

/**
 * Can this payment be deleted? Its closings reopen, so no LATER month may be
 * closed by another payment (closed months must stay a prefix).
 */
export function assertPaymentDeletable(closings: PayoutClosingRecord[], paymentId: string): void {
  const own = closings.filter((c) => c.paymentId === paymentId).map((c) => payoutMonthIndex(c.year, c.month));
  if (!own.length) return;
  const min = Math.min(...own);
  const later = closings.find((c) => c.paymentId !== paymentId && payoutMonthIndex(c.year, c.month) > min);
  if (later) {
    throw new Error(
      `Este pagamento fechou meses que vêm antes de ${monthLabelOf(later.year, later.month)}, fechado por outro pagamento. Exclua primeiro o pagamento mais recente.`,
    );
  }
}

/* ---- snapshot (JSON) ---- */

/** The statement as plain JSON (dates as YYYY-MM-DD). */
export function serializeStatement(s: PartnerPayoutStatement): unknown {
  return JSON.parse(JSON.stringify(s, (_k, v) => v));
}

const DATE_KEYS = new Set(["from", "through", "performedAt", "ref", "start", "end", "due", "paidAt", "laterMonth"]);

/** Back from JSON: the date fields become Dates again. */
export function reviveStatement(json: unknown): PartnerPayoutStatement {
  return JSON.parse(JSON.stringify(json), (k, v) =>
    DATE_KEYS.has(k) && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(v) : v,
  ) as PartnerPayoutStatement;
}
