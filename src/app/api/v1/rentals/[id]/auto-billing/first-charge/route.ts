import { NextResponse } from "next/server";
import { rateOn } from "@/core/rentals/rate-segments";
import { firstChargeProration } from "@/core/rentals/first-charge-proration";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { optIsoDate } from "@/app/api/v1/charges/charge-write";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/auto-billing/first-charge?firstDueDate=yyyy-mm-dd
 * → {full, prorated: {amount, from, through, days, cycleDays, extended,
 * uncoveredThrough}|null}. What the 1st rent charge would be: one cycle, or
 * every day from the rental start to the due date (post-paid, non-daily) —
 * shorter than a cycle (a part of it) or longer (`extended`: the cycle AND
 * the days before, which "one cycle" would leave uncharged up to
 * `uncoveredThrough`).
 * Nothing is saved.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const due = optIsoDate(new URL(req.url).searchParams.get("firstDueDate"), "firstDueDate");
    if (!due) throw new ValidationError("Dados inválidos", { firstDueDate: "Informe a data" });
    const rental = await container.rentals.getById(id);
    const p = firstChargeProration(rental, new Date(due));
    return NextResponse.json({
      full: rateOn(rental, new Date(due)),
      prorated: p
        ? {
            amount: p.prorated,
            from: p.from,
            through: p.through,
            days: p.days,
            cycleDays: p.cycleDays,
            extended: p.extended,
            uncoveredThrough: p.uncoveredThrough,
          }
        : null,
    });
  },
);
