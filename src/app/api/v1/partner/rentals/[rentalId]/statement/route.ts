import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { statementView } from "@/app/api/v1/statements/statement-view";
import { partnerRentalWindow } from "../../../partner-portal";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ rentalId: string }> };

/**
 * GET /api/v1/partner/rentals/:rentalId/statement?from=&through=&mode= — the
 * rent statement the customer sees (calendar, cycles, payments, labels), with
 * the period CLAMPED to the partner's window and without the customer's own
 * debts. Same shape as /me/rentals/:id/statement.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { rentalId } = await params;
  const window = await partnerRentalWindow(session.id, rentalId, session.preview);
  return NextResponse.json(await statementView(rentalId, new URL(req.url), false, window));
});
