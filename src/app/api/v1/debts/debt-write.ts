import type { DebtInput, DebtLenderInput } from "@/core/debts/debt.dto";
import { ValidationError } from "@/core/shared/errors";

type Body = Record<string, unknown>;

const optString = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

/**
 * JSON body → the core input (the core schema validates and its Zod errors
 * become `fields`). Same reading as the gestão form: lenders as a list (the
 * NAME of a registered one comes from the register, the server resolves it),
 * `countsAsCost` a boolean, empty dates are "not given".
 */
export function readDebtBody(body: Body): DebtInput {
  if (!Array.isArray(body.lenders) || body.lenders.length === 0) {
    const m = "Informe ao menos um credor";
    throw new ValidationError(m, { lenders: m });
  }
  if (!optString(body.borrowedAt)) {
    const m = "Informe a data do empréstimo";
    throw new ValidationError(m, { borrowedAt: m });
  }
  return {
    lenders: body.lenders as DebtLenderInput[],
    kind: (optString(body.kind) ?? "LOAN") as DebtInput["kind"],
    vehicleId: optString(body.vehicleId),
    countsAsCost: body.countsAsCost === true,
    principal: Number(body.principal),
    interestPercent:
      body.interestPercent == null || body.interestPercent === ""
        ? null
        : Number(body.interestPercent),
    interestPeriod: (optString(body.interestPeriod) ?? "TOTAL") as DebtInput["interestPeriod"],
    interestMode: (optString(body.interestMode) ?? "SIMPLE") as DebtInput["interestMode"],
    interestBase: (optString(body.interestBase) ?? "PRINCIPAL") as DebtInput["interestBase"],
    borrowedAt: new Date(String(body.borrowedAt)),
    dueDate: optString(body.dueDate) ? new Date(String(body.dueDate)) : null,
    installments: Number(body.installments || 1),
    notes: optString(body.notes),
  };
}
