import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { accountView } from "@/lib/partner-statement/account-view";
import { ownContract } from "../partner-contract-guard";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ contractId: string }> };

/** GET /api/v1/partner/contracts/:contractId/account — the partner's account (same shape as the gestão's). */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req);
  const { contractId } = await params;
  return NextResponse.json(await accountView(await ownContract(session, contractId)));
});
