import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import {
  debtInterest,
  elapsedPeriods,
  type Debt,
} from "@/core/debts/debt.entity";
import { ValidationError } from "@/core/shared/errors";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * POST /api/v1/debts/preview {principal, interestPercent?, interestPeriod,
 * interestMode, interestBase, borrowedAt, dueDate?, installments?} →
 * {elapsedPeriods, interest, total, perPeriod, installmentAmount|null,
 * firstDue|null, lastDue|null}. The registration dialog's preview, with the
 * SAME domain functions (`debtInterest`, `elapsedPeriods`) — "as of today",
 * on paper (no payments yet; the two bases only differ after the 1st one).
 * Nothing is saved. Same body as POST /debts (extra fields ignored).
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const b = (await readJsonBody(req)) as Record<string, unknown>;
  const principal = Number(b.principal);
  if (!Number.isFinite(principal) || principal < 0) {
    throw new ValidationError("Dados inválidos", { principal: "Informe quanto foi emprestado" });
  }
  const borrowed = typeof b.borrowedAt === "string" && b.borrowedAt.trim() ? b.borrowedAt.trim() : null;
  const percent = b.interestPercent == null || b.interestPercent === "" ? null : Number(b.interestPercent);
  const draft = {
    principal,
    interestPercent: percent,
    interestPeriod: String(b.interestPeriod ?? "TOTAL") as Debt["interestPeriod"],
    interestMode: String(b.interestMode ?? "SIMPLE") as Debt["interestMode"],
    interestBase: String(b.interestBase ?? "PRINCIPAL") as Debt["interestBase"],
    payments: [],
    borrowedAt: new Date(`${borrowed ?? new Date().toISOString().slice(0, 10)}T00:00:00.000Z`),
  };
  const now = new Date();
  const interest = round2(debtInterest(draft, now));
  const total = round2(principal + interest);
  const parcels = Math.max(1, Math.trunc(Number(b.installments) || 1));
  const due = typeof b.dueDate === "string" && b.dueDate.trim() ? b.dueDate.trim() : null;
  let firstDue: string | null = null;
  let lastDue: string | null = null;
  if (due) {
    const first = new Date(`${due}T00:00:00.000Z`);
    const last = new Date(first);
    last.setUTCMonth(last.getUTCMonth() + parcels - 1);
    firstDue = first.toISOString().slice(0, 10);
    lastDue = last.toISOString().slice(0, 10);
  }
  return NextResponse.json({
    elapsedPeriods: Math.round(elapsedPeriods(draft, now) * 100) / 100,
    interest,
    total,
    /** What a recurring rate adds per month/year (on the principal). */
    perPeriod: round2((principal * (percent ?? 0)) / 100),
    installmentAmount: parcels > 1 ? round2(total / parcels) : null,
    firstDue,
    lastDue,
  });
});
