import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/finance/transfers → {items[{id, sourceAccount, purpose, amount,
 * pixKeyType, pixOwnerName, description, customer{id,name}|null,
 * reimbursementRequestId, endToEnd, status, createdAt}]}: HISTORY of the pix
 * the platform emitted before money-out was removed. READ-ONLY — there is no
 * route to emit a new one (money never leaves through the system). The pix key
 * itself is not exposed.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const transfers = await container.transfers.listAll();
  return NextResponse.json({
    items: transfers.map((t) => ({
      id: t.id,
      sourceAccount: t.sourceAccount,
      purpose: t.purpose,
      amount: t.amount,
      pixKeyType: t.pixKeyType,
      pixOwnerName: t.pixOwnerName,
      description: t.description,
      customer: t.customerId ? { id: t.customerId, name: t.customerName ?? null } : null,
      reimbursementRequestId: t.reimbursementRequestId,
      endToEnd: t.endToEnd,
      status: t.status,
      createdAt: t.createdAt,
    })),
  });
});
