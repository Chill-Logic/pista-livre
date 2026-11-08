import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { optIsoDate } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "./billing-view";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/billing?from=&through= → the billing view of the
 * rental (see billing-view.ts): automação + suggested 1st charge, value
 * segments, days without charge, waived days, discounts, pix received + credit,
 * reconciliation (narrowed by the optional period). Read-only.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const q = new URL(req.url).searchParams;
    return NextResponse.json(
      await rentalBillingView(id, {
        from: optIsoDate(q.get("from"), "from"),
        through: optIsoDate(q.get("through"), "through"),
      }),
    );
  },
);
