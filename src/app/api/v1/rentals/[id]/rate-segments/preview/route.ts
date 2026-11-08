import { NextResponse } from "next/server";
import { transitionPreview } from "@/core/rentals/rate-segment-preview";
import { ValidationError } from "@/core/shared/errors";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { isoDate } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../../billing/billing-view";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/rate-segments/preview?from=&ratePeriod= →
 * {periodChanged, preview: {start, firstDue, shiftedFrom, catchUp,
 * partialFrom}|null}. The gestão dialog's preview of a PERIOD change (same
 * function): the new series starts on the first uncovered day (or `from`, if
 * later — then the old cycle's piece is prorated from `partialFrom`), the 1st
 * due date (`shiftedFrom` = the nominal one pushed off a Sunday/holiday) and
 * `catchUp` = how many are already due (they go out on save). Same period → null.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const q = new URL(req.url).searchParams;
    const from = isoDate(q.get("from"), "from", "Informe a data de início");
    const period = (q.get("ratePeriod") ?? "").toUpperCase();
    if (!["DAILY", "WEEKLY", "MONTHLY"].includes(period)) {
      throw new ValidationError("Dados inválidos", { ratePeriod: "Periodicidade inválida" });
    }
    const view = await rentalBillingView(id);
    const periodChanged = period !== view.rateSegments.current.ratePeriod;
    return NextResponse.json({
      periodChanged,
      preview: periodChanged
        ? transitionPreview({
            from,
            period,
            firstUncovered: view.rateSegments.firstUncovered,
            timing: view.autoBilling.timing,
            today: view.today,
          })
        : null,
    });
  },
);
