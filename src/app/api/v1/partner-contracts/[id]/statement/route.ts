import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { monthView, parseMonthParam } from "@/lib/partner-statement/account-view";
import { requirePartnerStaff } from "../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/partner-contracts/:id/statement?month=AAAA-MM → the month's
 * statement document {key, previous, next, document{header, status, vehicles
 * [lines], summary, payments, maintenances, notes}, receipts, summaryText}.
 * Without `month`: the oldest open month (else the last ended one). Closed
 * months come frozen as they were paid.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const contract = await container.partners.getContract(id);
  const month = parseMonthParam(new URL(req.url).searchParams.get("month"));
  return NextResponse.json(await monthView(contract, month, "staff"));
});
