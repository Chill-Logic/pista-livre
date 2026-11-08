import { NextResponse } from "next/server";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { weekdayLabel } from "@/lib/labels";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readJson } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../billing/billing-view";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/rentals/:id/skip-weekdays {weekdays: number[] (0=Dom..6=Sáb)} →
 * billing. Days the DAILY doesn't charge (house rule: Sunday). Changing it
 * first freezes the past with the OLD rule (those days stay waived). All 7 →
 * 422 (that's turning auto-billing off). Ignored outside DAILY.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = await readJson(req);
    if (!Array.isArray(body.weekdays)) {
      throw new ValidationError("Dados inválidos", { weekdays: "Informe os dias da semana" });
    }
    const weekdays = body.weekdays.map(Number);
    if (weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
      throw new ValidationError("Dados inválidos", { weekdays: "Dia da semana inválido" });
    }
    await container.rentals.setBillingSkipWeekdays(id, weekdays, {
      today: todayCalendarInBrasilia(),
      reasonFor: weekdayLabel,
    });
    return NextResponse.json(await rentalBillingView(id));
  },
);
