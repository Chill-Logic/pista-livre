import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { todayISOInBrasilia } from "@/core/shared/date";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { optIsoDate } from "@/app/api/v1/charges/charge-write";
import { chargeChannel, chargesToCancel } from "../termination-write";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/termination/preview?date=YYYY-MM-DD (default today,
 * Brasília) → {date, chargesToCancel[{id, dueDate, amount, channel,
 * description}], autoBillingEnabled, vehicle{id, plate}}. What "Rescindir" on
 * that day would cancel — the open charges due AFTER it (Asaas and manual);
 * the ones due up to it stay open. Nothing is changed.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const rental = await container.rentals.getById(id); // 404
    const date = optIsoDate(new URL(req.url).searchParams.get("date"), "date") ?? todayISOInBrasilia();
    const charges = await chargesToCancel(id, date);
    return NextResponse.json({
      date,
      chargesToCancel: charges.map((c) => ({
        id: c.id,
        dueDate: c.dueDate,
        amount: c.amount,
        channel: chargeChannel(c),
        description: c.label,
        purpose: c.purpose,
      })),
      autoBillingEnabled: rental.autoBillingEnabled,
      vehicle: { id: rental.vehicle.id, plate: rental.vehicle.plate },
    });
  },
);
