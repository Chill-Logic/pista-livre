import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { statementPdfResponse } from "@/app/api/v1/statements/statement-view";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/statement/pdf?from=&through=&mode= → application/pdf
 * (fetch with the Bearer → blob). No statement yet → 422.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    return statementPdfResponse(id, new URL(req.url), true);
  },
);
