import {
  debtInstallments,
  debtMonthlyCost,
  debtRemainingInstallments,
  lendersLabel,
  nextDueDate,
  type DebtWithBalance,
} from "@/core/debts/debt.entity";
import { debtStatusBadge } from "@/lib/debt-view";

/**
 * A company debt as the SPA lists it. Everything derived (balance, plan,
 * status) comes from the domain — the same functions the Financeiro uses —
 * so the SPA never recomputes interest or the cascade of payments.
 */
export function toDebtListDto(debt: DebtWithBalance, today: Date) {
  const b = debt.balance;
  const due = nextDueDate(debt, b, today);
  const overdue = !b.settled && due != null && due < today;
  const status = debtStatusBadge(debt, b, overdue);
  return {
    id: debt.id,
    lenders: debt.lenders.map((l) => ({
      id: l.id,
      type: l.type,
      name: l.name,
      customerId: l.customerId,
      supplierId: l.supplierId,
      userId: l.userId,
    })),
    lendersLabel: lendersLabel(debt.lenders),
    kind: debt.kind,
    vehicleId: debt.vehicleId,
    countsAsCost: debt.countsAsCost,
    principal: debt.principal,
    interestPercent: debt.interestPercent,
    interestPeriod: debt.interestPeriod,
    interestMode: debt.interestMode,
    interestBase: debt.interestBase,
    borrowedAt: debt.borrowedAt,
    dueDate: debt.dueDate,
    installments: debt.installments,
    nextDueDate: due,
    overdue,
    /** Selo da gestão: "Quitado" / "Atrasado" / "Vencido" / "Em dia" / "Em aberto". */
    status: { label: status.label, variant: status.variant },
    monthlyCost: debtMonthlyCost(debt, b),
    remainingInstallments: debtRemainingInstallments(debt, b, today),
    balance: {
      principal: b.principal,
      interest: b.interest,
      total: b.total,
      paid: b.paid,
      disbursed: b.disbursed,
      surcharge: b.surcharge,
      discount: b.discount,
      outstanding: b.outstanding,
      settled: b.settled,
      lastPaymentAt: b.lastPaymentAt,
      elapsedPeriods: b.elapsedPeriods,
      accruedUntil: b.accruedUntil,
    },
    createdAt: debt.createdAt,
  };
}

/** Plan of installments (cascade of real payments over the derived plan). */
export function debtPlanDto(debt: DebtWithBalance, today: Date) {
  return debtInstallments(debt, debt.balance, today).map((i) => ({
    ...i,
    /** What's left on this installment (amount − paid, never negative) — the payment suggestion. */
    due: Math.max(0, Math.round((i.amount - i.paid) * 100) / 100),
  }));
}
