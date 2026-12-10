import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { statementPdfResponse } from "@/app/api/v1/statements/statement-view";
import { partnerRentalWindow } from "../../../../partner-portal";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ rentalId: string }> };

/** GET /api/v1/partner/rentals/:rentalId/statement/pdf — the same statement as PDF (partner's window, no customer debts). */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { rentalId } = await params;
  const window = await partnerRentalWindow(session.id, rentalId, session.preview);
  return statementPdfResponse(rentalId, new URL(req.url), false, window);
});
