import { NextResponse } from "next/server";
import { planCautionCharges } from "@/core/rentals/caution-plan";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/charges/caution-plan → {items[{label, amount,
 * dueDate, emitted}]}: the caução charges the rental's contract config implies
 * (FIXED one; WEEKLY on the weekday; INSTALLMENTS entrada + saldos) — the
 * dialog's preview. `emitted` = already a CAUTION charge on that due date (the
 * emission skips it). Empty when there's no caução configured.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const rental = await container.rentals.getById(id); // 404
    const plan = planCautionCharges(rental);
    const emitted = await Promise.all(
      plan.map((i) => container.billing.hasChargeOn(id, "CAUTION", new Date(i.dueDate))),
    );
    return NextResponse.json({
      items: plan.map((i, n) => ({ ...i, emitted: emitted[n] })),
    });
  },
);
