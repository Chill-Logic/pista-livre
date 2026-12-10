import { NextResponse } from "next/server";
import { cautionEmitOn, planCautionCharges } from "@/core/rentals/caution-plan";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { container } from "@/infra/container";
import { cautionRowsState } from "../../../caution-match";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/charges/caution-plan → {items[{label, amount,
 * dueDate, emitted}]}: the caução charges the rental's contract config implies
 * (FIXED one; WEEKLY on the weekday; INSTALLMENTS entrada + saldos) — the
 * dialog's preview. `emitted` = already charged — on that due date or, on another
 * day, with the same amount (the emission skips it). `emitOn` = the day the
 * automatic caução emits it (yyyy-mm-dd; null = it won't: charged or past due).
 * Empty when there's no caução configured.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const rental = await container.rentals.getById(id); // 404
    const plan = planCautionCharges(rental);
    const { emitted, labels } = await cautionRowsState(id, plan);
    const today = todayCalendarInBrasilia().toISOString().slice(0, 10);
    return NextResponse.json({
      // The label is the one the charge goes out with ("Parcela 2/4").
      items: plan.map((i, n) => ({
        ...i,
        label: labels[n] ?? i.label,
        emitted: emitted[n],
        emitOn: cautionEmitOn(i, emitted[n], today),
      })),
    });
  },
);
