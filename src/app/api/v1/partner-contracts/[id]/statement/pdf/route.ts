import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { monthPdf, parseMonthParam, pdfResponse } from "@/lib/partner-statement/account-view";
import { requirePartnerStaff } from "../../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/partner-contracts/:id/statement/pdf?month=AAAA-MM — the staff statement as PDF. */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const contract = await container.partners.getContract(id);
  const month = parseMonthParam(new URL(req.url).searchParams.get("month"));
  return pdfResponse(await monthPdf(contract, month, "staff"));
});
