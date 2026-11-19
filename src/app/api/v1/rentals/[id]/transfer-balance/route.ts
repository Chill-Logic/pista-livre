import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { optText, readJson } from "@/app/api/v1/charges/charge-write";
import { customerDebtsView } from "@/app/api/v1/customers/[id]/debts/debts-view";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/transfer-balance {startsAt? (yyyy-mm-dd, default
 * today), notes?} → 201 {debtId, debts: the customer's debts view}.
 * Moves the open rent of an ENDED rental into a customer debt (SETTLEMENT):
 * the amount is the ledger's, computed here; the rental gets a credit of the
 * same value pointing to the debt. Deleting the debt undoes both.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    const body = await readJson(req);
    const debt = await container.customerDebts.transferRentBalance(
      id,
      { startsAt: optText(body.startsAt), notes: optText(body.notes) },
      staff.id,
    );
    return NextResponse.json(
      { debtId: debt.id, debts: await customerDebtsView(debt.customerId) },
      { status: 201 },
    );
  },
);
