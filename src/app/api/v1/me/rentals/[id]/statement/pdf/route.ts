import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { statementPdfResponse } from "@/app/api/v1/statements/statement-view";
import { ownRental } from "../../../../me-dto";

export const OPTIONS = preflight;

/** GET /api/v1/me/rentals/:id/statement/pdf — the PDF, own rental only. */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    await ownRental(id, customer.id);
    return statementPdfResponse(id, new URL(req.url));
  },
);
