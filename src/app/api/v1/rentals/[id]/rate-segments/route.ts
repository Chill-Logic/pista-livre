import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { billRental } from "@/infra/jobs/rent-billing.job";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readJson } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../billing/billing-view";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/rate-segments {from (YYYY-MM-DD, after the last
 * segment), rate, ratePeriod (DAILY|WEEKLY|MONTHLY), debtShare?,
 * debtSharePeriod?} → {billing, billed}. IK. A new value FROM a date — only
 * appends at the end (history isn't rewritten). A period change may have a
 * catch-up (e.g. the dailies of a month that became daily): with auto-billing
 * on and the rental ACTIVE it goes out NOW, like the gestão — `billed` = how
 * many charges came out. Preview first: GET .../rate-segments/preview.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = await readJson(req);
      await container.rentals.addRateSegment(id, {
        from: String(body.from ?? "").trim(),
        rate: Number(body.rate),
        ratePeriod: String(body.ratePeriod ?? ""),
        debtShare: Number(body.debtShare || 0),
        debtSharePeriod: String(body.debtSharePeriod ?? ""),
      });
      const rental = await container.rentals.getById(id);
      const billed =
        rental.autoBillingEnabled && rental.status === "ACTIVE" ? await billRental(rental) : 0;
      return NextResponse.json({ billing: await rentalBillingView(id), billed });
    }, apiErrorResponse);
  },
);
