import {
  debtInstallments,
  installmentPayments,
  type DebtWithBalance,
} from "../debts/debt.entity";
import {
  addMonths,
  currentMonthKey,
  dayOfMonth,
  monthKeyOf,
  monthRange,
  type MonthKey,
} from "../shared/month";
import type {
  LinkWithVehicle,
  Supplier,
  SupplierBilling,
  SupplierScope,
} from "../suppliers/supplier.entity";
import type { ExpenseWithRefs, VehicleRef } from "./expense.entity";

// The month's bills, DERIVED: each active fixed cost expects one bill per month
// (or one per linked vehicle) from its start to its end; a recorded expense
// says what happened to it. Nothing recorded = still open. Debt installments
// come from the debt's own plan, and one-offs are just the recorded ones.

export type MonthItemKind = "FIXED" | "DEBT" | "ONE_OFF";
/** PARTIAL only happens on a debt installment (paid in pieces). */
export type MonthItemStatus = "OPEN" | "PAID" | "PARTIAL" | "WAIVED";

export interface MonthItem {
  /** Stable per item and month (the SPA's list key). */
  key: string;
  kind: MonthItemKind;
  month: MonthKey;
  supplier: {
    id: string;
    name: string;
    scope: SupplierScope;
    billing: SupplierBilling;
  } | null;
  vehicle: VehicleRef | null;
  debt: {
    id: string;
    label: string;
    kind: string;
    installment: number;
    installments: number;
  } | null;
  description: string;
  /** What the cost says it should be (null when nothing predicts it). */
  expected: number | null;
  dueDate: Date | null;
  status: MonthItemStatus;
  /**
   * Recorded amount (expense), or the cash paid for the installment — late
   * fee included (see `surcharge`).
   */
  amount: number | null;
  /** Installment only: the late fee inside `amount` (null = none). */
  surcharge: number | null;
  /** Installment only: how much of it is paid off (what the balance counts). */
  covered: number | null;
  paidAt: Date | null;
  /** The recorded expense behind the item (null = nothing recorded yet). */
  expense: {
    id: string;
    notes: string | null;
    createdByName: string | null;
    updatedAt: Date;
  } | null;
}

export interface MonthTotals {
  /** Everything the month weighs (waived months weigh nothing). */
  expected: number;
  paid: number;
  open: number;
}

/** A debt plus how the screens name it. */
export interface DebtForMonth {
  debt: DebtWithBalance;
  label: string;
  vehicle: VehicleRef | null;
}

export interface MonthContext {
  suppliers: Supplier[];
  links: LinkWithVehicle[];
  /** Every recorded expense up to (at least) the last month asked for. */
  expenses: ExpenseWithRefs[];
  debts: DebtForMonth[];
  today: Date;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** First month a cost shows up: its "desde", else the month it was created. */
export function supplierStartMonth(supplier: Supplier): MonthKey {
  return supplier.startsOn
    ? monthKeyOf(supplier.startsOn)
    : currentMonthKey(supplier.createdAt);
}

function supplierRef(s: Supplier): NonNullable<MonthItem["supplier"]> {
  return { id: s.id, name: s.name, scope: s.scope, billing: s.billing };
}

function vehicleOf(link: LinkWithVehicle): VehicleRef {
  return { id: link.vehicleId, plate: link.plate, label: link.vehicleLabel };
}

/** The bills a cost expects in a month: none, one, or one per vehicle. */
function expectedSlots(
  supplier: Supplier,
  links: LinkWithVehicle[],
  month: MonthKey,
): { vehicle: VehicleRef | null; expected: number }[] {
  if (!supplier.active || month < supplierStartMonth(supplier)) return [];
  if (supplier.endsOn && month > monthKeyOf(supplier.endsOn)) return [];
  if (supplier.scope === "COMPANY") {
    return [{ vehicle: null, expected: supplier.monthlyAmount }];
  }
  const active = links.filter((l) => l.active);
  if (active.length === 0) return [];
  if (supplier.billing === "PER_VEHICLE") {
    return active.map((l) => ({ vehicle: vehicleOf(l), expected: l.monthlyAmount }));
  }
  return [
    {
      vehicle: null,
      expected: round2(active.reduce((sum, l) => sum + l.monthlyAmount, 0)),
    },
  ];
}

function fromExpense(expense: ExpenseWithRefs | undefined) {
  if (!expense) {
    return {
      status: "OPEN" as const,
      amount: null,
      surcharge: null,
      covered: null,
      paidAt: null,
      expense: null,
    };
  }
  return {
    status: expense.status,
    amount: expense.amount,
    surcharge: null,
    covered: null,
    paidAt: expense.paidAt,
    expense: {
      id: expense.id,
      notes: expense.notes,
      createdByName: expense.createdByName,
      updatedAt: expense.updatedAt,
    },
  };
}

/**
 * A fixed cost's items in a month. A recorded expense that no slot expects
 * (vehicle unlinked since, cost inactive, month before the start) still shows,
 * with `expected: null` — what was recorded never disappears.
 */
export function fixedCostItems(
  supplier: Supplier,
  links: LinkWithVehicle[],
  expenses: ExpenseWithRefs[],
  month: MonthKey,
): MonthItem[] {
  const recorded = expenses.filter(
    (e) => e.supplierId === supplier.id && monthKeyOf(e.competence) === month,
  );
  const dueDate = supplier.dueDay ? dayOfMonth(month, supplier.dueDay) : null;
  const used = new Set<string>();

  const item = (
    vehicle: VehicleRef | null,
    expected: number | null,
    expense: ExpenseWithRefs | undefined,
  ): MonthItem => {
    if (expense) used.add(expense.id);
    return {
      key: `fixed:${supplier.id}:${vehicle?.id ?? "-"}:${month}`,
      kind: "FIXED",
      month,
      supplier: supplierRef(supplier),
      vehicle,
      debt: null,
      description: supplier.name,
      expected,
      dueDate,
      ...fromExpense(expense),
    };
  };

  const items = expectedSlots(supplier, links, month).map((slot) =>
    item(
      slot.vehicle,
      slot.expected,
      recorded.find((e) => (e.vehicleId ?? null) === (slot.vehicle?.id ?? null)),
    ),
  );
  for (const e of recorded) {
    if (!used.has(e.id)) items.push(item(e.vehicle, null, e));
  }
  return items;
}

function oneOffItem(expense: ExpenseWithRefs): MonthItem {
  const month = monthKeyOf(expense.competence);
  return {
    key: `expense:${expense.id}`,
    kind: "ONE_OFF",
    month,
    supplier: null,
    vehicle: expense.vehicle,
    debt: null,
    description: expense.description ?? "Despesa avulsa",
    expected: null,
    dueDate: null,
    ...fromExpense(expense),
  };
}

/** The installments of a debt's plan that fall in the month. */
function debtItems(entry: DebtForMonth, month: MonthKey, today: Date): MonthItem[] {
  const { debt } = entry;
  const plan = debtInstallments(debt, debt.balance, today);
  const payments = installmentPayments(plan, debt.payments);
  return plan
    .map((p, i) => ({ p, paid: payments[i] }))
    .filter(({ p }) => monthKeyOf(p.dueDate) === month)
    .map(({ p, paid }) => ({
      key: `debt:${debt.id}:${p.number}`,
      kind: "DEBT" as const,
      month,
      supplier: null,
      vehicle: entry.vehicle,
      debt: {
        id: debt.id,
        label: entry.label,
        kind: debt.kind,
        installment: p.number,
        installments: plan.length,
      },
      description: entry.label,
      expected: p.amount,
      dueDate: p.dueDate,
      // No "overdue" here: the month view only says what's done and what
      // isn't (an overdue one paid in part is still PARTIAL).
      status: p.status === "PAID" ? "PAID" : p.paid > 0 ? "PARTIAL" : "OPEN",
      amount: paid.disbursed > 0 ? paid.disbursed : null,
      surcharge: paid.surcharge > 0 ? paid.surcharge : null,
      paidAt: paid.paidAt,
      covered: p.paid,
      expense: null,
    }));
}

/** What is still due on an item (0 when paid or waived). */
export function openAmount(item: MonthItem): number {
  if (item.status === "PAID" || item.status === "WAIVED") return 0;
  if (item.kind === "DEBT") return round2((item.expected ?? 0) - (item.covered ?? 0));
  return item.amount ?? item.expected ?? 0;
}

function paidAmount(item: MonthItem): number {
  // What left the cash: a late fee counts, it was paid.
  if (item.kind === "DEBT") return item.amount ?? 0;
  return item.status === "PAID" ? (item.amount ?? item.expected ?? 0) : 0;
}

export function monthTotals(items: MonthItem[]): MonthTotals {
  let paid = 0;
  let open = 0;
  for (const item of items) {
    paid += paidAmount(item);
    open += openAmount(item);
  }
  return { expected: round2(paid + open), paid: round2(paid), open: round2(open) };
}

const linksOf = (ctx: MonthContext, supplierId: string) =>
  ctx.links.filter((l) => l.supplierId === supplierId);

/** Every item of a month: fixed costs, debt installments and one-offs. */
export function monthItems(ctx: MonthContext, month: MonthKey): MonthItem[] {
  return [
    ...ctx.suppliers.flatMap((s) =>
      fixedCostItems(s, linksOf(ctx, s.id), ctx.expenses, month),
    ),
    ...ctx.debts.flatMap((d) => debtItems(d, month, ctx.today)),
    ...ctx.expenses
      .filter((e) => !e.supplierId && monthKeyOf(e.competence) === month)
      .map(oneOffItem),
  ];
}

export interface PendingMonth {
  month: MonthKey;
  count: number;
  amount: number;
}

/**
 * Months BEFORE `month` that still have something open — so last month's
 * unpaid bill doesn't vanish when the calendar turns. Newest first.
 */
export function pendingBefore(ctx: MonthContext, month: MonthKey): PendingMonth[] {
  const firstMonths = [
    ...ctx.suppliers.map(supplierStartMonth),
    ...ctx.expenses.map((e) => monthKeyOf(e.competence)),
    ...ctx.debts.flatMap((d) => (d.debt.dueDate ? [monthKeyOf(d.debt.dueDate)] : [])),
  ];
  if (firstMonths.length === 0) return [];
  const from = firstMonths.reduce((a, b) => (a < b ? a : b));

  const out: PendingMonth[] = [];
  for (const key of monthRange(from, addMonths(month, -1))) {
    const open = monthItems(ctx, key).filter((i) => openAmount(i) > 0);
    if (open.length === 0) continue;
    out.push({
      month: key,
      count: open.length,
      amount: round2(open.reduce((sum, i) => sum + openAmount(i), 0)),
    });
  }
  return out.reverse();
}

export interface SupplierMonth {
  month: MonthKey;
  items: MonthItem[];
  totals: MonthTotals;
}

/**
 * A fixed cost's history, newest first: from its start (or its oldest record)
 * to the current month (or its end, or its newest record).
 */
export function supplierMonths(
  supplier: Supplier,
  links: LinkWithVehicle[],
  expenses: ExpenseWithRefs[],
  today: Date,
): SupplierMonth[] {
  const recorded = expenses
    .filter((e) => e.supplierId === supplier.id)
    .map((e) => monthKeyOf(e.competence));
  const now = currentMonthKey(today);
  const end = supplier.endsOn ? monthKeyOf(supplier.endsOn) : now;
  const from = [supplierStartMonth(supplier), ...recorded].reduce((a, b) => (a < b ? a : b));
  const to = [end < now ? end : now, ...recorded].reduce((a, b) => (a > b ? a : b));

  return monthRange(from, to)
    .map((month) => {
      const items = fixedCostItems(supplier, links, expenses, month);
      return { month, items, totals: monthTotals(items) };
    })
    .filter((m) => m.items.length > 0)
    .reverse();
}
