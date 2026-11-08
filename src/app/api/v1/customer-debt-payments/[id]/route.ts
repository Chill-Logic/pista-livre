import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { customerDebtsView, customerOfDebt } from "@/app/api/v1/customers/[id]/debts/debts-view";

export const OPTIONS = preflight;

/** DELETE /api/v1/customer-debt-payments/:id → the customer's debts view (the balance comes back). */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const payment = await container.customerDebts.removePayment(id); // 404
    return NextResponse.json(await customerDebtsView(await customerOfDebt(payment.debtId)));
  },
);
