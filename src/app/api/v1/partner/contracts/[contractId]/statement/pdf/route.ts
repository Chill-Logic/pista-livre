import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { monthPdf, parseMonthParam, pdfResponse } from "@/lib/partner-statement/account-view";
import { ownContract } from "../../partner-contract-guard";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ contractId: string }> };

/** GET /api/v1/partner/contracts/:contractId/statement/pdf?month=AAAA-MM — the partner's statement as PDF. */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { contractId } = await params;
  const month = parseMonthParam(new URL(req.url).searchParams.get("month"));
  return pdfResponse(await monthPdf(await ownContract(session, contractId), month, "partner"));
});
