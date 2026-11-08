import { NextResponse } from "next/server";
import {
  INSTALLMENT_PERIODICITIES,
  planInstallments,
  type InstallmentPeriodicity,
} from "@/core/payments/installment-plan";
import { ValidationError } from "@/core/shared/errors";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { isoDate, money } from "../charge-write";

export const OPTIONS = preflight;

/**
 * GET /api/v1/charges/installment-plan?total=&count=&periodicity=WEEKLY|BIWEEKLY|MONTHLY&firstDueDate=
 * → {items[{label "Parcela 1/N", amount, dueDate}]}. The gestão's split (last
 * parcel absorbs the cents; MONTHLY keeps the day, clamped to month end) —
 * so the SPA's preview matches what gets emitted. Pure: nothing is saved.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const q = new URL(req.url).searchParams;
  const total = money(q.get("total"), "total");
  const count = Number(q.get("count"));
  if (!Number.isInteger(count) || count < 1 || count > 120) {
    throw new ValidationError("Dados inválidos", { count: "Número de parcelas inválido (1–120)" });
  }
  const periodicity = (q.get("periodicity") ?? "MONTHLY").toUpperCase();
  if (!(INSTALLMENT_PERIODICITIES as readonly string[]).includes(periodicity)) {
    throw new ValidationError("Dados inválidos", { periodicity: "Periodicidade inválida" });
  }
  return NextResponse.json({
    items: planInstallments({
      total,
      count,
      periodicity: periodicity as InstallmentPeriodicity,
      firstDueDate: isoDate(q.get("firstDueDate"), "firstDueDate", "Informe o 1º vencimento"),
    }),
  });
});
