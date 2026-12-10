import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { accountView } from "@/lib/partner-statement/account-view";
import { requirePartnerStaff } from "../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/partner-contracts/:id/account → the partner's account on the
 * contract: totals {payout, paid, balance, credit, openMonths, overdueMonths},
 * firstOpenMonth, months[] (newest first: status OPEN|PARTIAL|PAID|NO_PAYOUT|
 * RUNNING, payout, paid, missing, dueDate, overdue, closed) and payments[]
 * (with allocations, closedMonths and receipts). Any contract status.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const contract = await container.partners.getContract(id);
  return NextResponse.json(await accountView(contract));
});
