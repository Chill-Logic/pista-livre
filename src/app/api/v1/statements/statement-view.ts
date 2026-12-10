import { isRentLike, paymentAmounts } from "@/core/payments/payment.entity";
import { isPaymentOpen } from "@/core/payments/overdue";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import {
  closingLegend,
  cycleDueLabel,
  cyclePaymentLines,
  cycleRangeLabel,
  cycleStateLabel,
  statementTotals,
  totalsStateLabel,
  type RentStatementReportModel,
} from "@/core/rentals/rent-statement-report.html";
import type { StatementMode } from "@/core/rentals/rent-statement";
import { isDomainError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { customerDebtOriginLabel, terminationReasonsLabel } from "@/lib/labels";
import { optIsoDate } from "@/app/api/v1/charges/charge-write";

/** The partner's view: the period clamped to their window, no customer debts. */
export interface PartnerStatementScope {
  from: string;
  to: string | null;
}

const clampDay = (day: string | null, scope: PartnerStatementScope | undefined, edge: "from" | "to") => {
  if (!scope) return day;
  if (edge === "from") return !day || day < scope.from ? scope.from : day;
  if (scope.to === null) return day;
  return !day || day > scope.to ? scope.to : day;
};

/** `?from=&through=&mode=OLDEST|BY_DAY` (`saldo`/`dia` accepted too) → options. */
export function statementOptions(url: URL, staff = false, partner?: PartnerStatementScope) {
  const q = url.searchParams;
  const from = clampDay(optIsoDate(q.get("from"), "from") ?? null, partner, "from");
  const through = clampDay(optIsoDate(q.get("through"), "through") ?? null, partner, "to");
  const raw = (q.get("mode") ?? "").toUpperCase();
  const mode: StatementMode = raw === "BY_DAY" || raw === "DIA" ? "BY_DAY" : "OLDEST";
  return {
    from: from ? new Date(`${from}T00:00:00Z`) : null,
    through: through ? new Date(`${through}T00:00:00Z`) : null,
    mode,
    // Why it was terminated (e.g. inadimplência) is for the staff only.
    terminationReasonsLabel: staff ? terminationReasonsLabel : undefined,
    omitDebts: Boolean(partner),
  };
}

/**
 * The rent statement as JSON: the same model the screen and the PDF render
 * (`statement` = calendar days, cycles, payments, balance…) PLUS every label
 * the gestão prints (cycle range/state/due, payment lines with "foi para"/
 * "sobra de", totals, legend) — computed by the same functions, so the SPA
 * never re-words money. A rental without rent ledger yet → `{available: false}`.
 */
export async function statementView(rentalId: string, url: URL, staff = false, partner?: PartnerStatementScope) {
  let model: RentStatementReportModel;
  try {
    model = await container.rentStatements.buildModel(
      rentalId,
      statementOptions(url, staff, partner),
      customerDebtOriginLabel,
    );
  } catch (error) {
    if (isDomainError(error) && error.code === "VALIDATION_ERROR") {
      return { available: false as const, message: error.message };
    }
    throw error;
  }
  const s = model.statement;
  return {
    available: true as const,
    // "Próximo vencimento" = a cobrança de aluguel em aberto mais próxima, de
    // verdade — não o ciclo estimado (dono, 2026-11-15). Null = nenhuma.
    nextCharge: await nextOpenRentCharge(rentalId),
    customerName: model.customerName,
    vehicleLabel: model.vehicleLabel,
    plate: model.plate,
    generatedAtLabel: model.generatedAtLabel,
    termination: model.termination,
    debts: model.debts,
    statement: s,
    labels: {
      totals: statementTotals(s),
      totalsState: totalsStateLabel(s),
      closingLegend: closingLegend(s.days),
      cycles: s.cycles.map((c) => ({
        range: cycleRangeLabel(c),
        state: cycleStateLabel(c),
        due: cycleDueLabel(c),
        payments: cyclePaymentLines(c, s),
      })),
    },
  };
}

/** The earliest unpaid rent charge due today or later (null = none emitted). */
async function nextOpenRentCharge(rentalId: string) {
  const today = todayCalendarInBrasilia();
  const open = (await container.billing.listStoredChargesByRental(rentalId))
    .filter(
      (c) =>
        isRentLike(c.purpose) &&
        isPaymentOpen(c) &&
        c.dueDate != null &&
        new Date(c.dueDate) >= today,
    )
    .sort((a, b) => new Date(a.dueDate as Date).getTime() - new Date(b.dueDate as Date).getTime());
  const next = open[0];
  if (!next) return null;
  return {
    id: next.id,
    amount: paymentAmounts(next).amount,
    dueDate: new Date(next.dueDate as Date).toISOString().slice(0, 10),
    referenceDate: next.referenceDate ? new Date(next.referenceDate).toISOString().slice(0, 10) : null,
  };
}

/** The PDF (same as the gestão's "Exportar"), inline with its standard file name. */
export async function statementPdfResponse(
  rentalId: string,
  url: URL,
  staff = false,
  partner?: PartnerStatementScope,
): Promise<Response> {
  const { fileName, pdf } = await container.rentStatements.generatePdf(
    rentalId,
    statementOptions(url, staff, partner),
    customerDebtOriginLabel,
  );
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${fileName}"`,
    },
  });
}
