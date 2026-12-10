import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { monthView, parseMonthParam } from "@/lib/partner-statement/account-view";
import { ownContract } from "../partner-contract-guard";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ contractId: string }> };

/**
 * GET /api/v1/partner/contracts/:contractId/statement?month=AAAA-MM — the
 * month's statement as the partner sees it: every maintenance of his
 * vehicles, nothing about reimbursement requests.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { contractId } = await params;
  const month = parseMonthParam(new URL(req.url).searchParams.get("month"));
  return NextResponse.json(await monthView(await ownContract(session, contractId), month, "partner"));
});
