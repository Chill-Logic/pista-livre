import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { isDomainError, ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { customerDebtsView, customerOfDebt } from "@/app/api/v1/customers/[id]/debts/debts-view";

export const OPTIONS = preflight;

/**
 * POST /api/v1/customer-debts/:id/payments {amount, paidAt, notes?} → 201 view.
 * IK. A DIRECT payment (cash, outside the daily rent). More than what's left →
 * 422 `fields.amount`.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const customerId = await customerOfDebt(id);
      const body = (await readJsonBody(req)) as Record<string, unknown>;
      try {
        await container.customerDebts.addPayment(
          id,
          {
            amount: Number(body.amount),
            paidAt: String(body.paidAt ?? "").trim(),
            notes: body.notes == null ? null : String(body.notes),
          },
          staff.id,
        );
      } catch (error) {
        if (isDomainError(error) && error.code === "VALIDATION_ERROR") {
          const m = error.message;
          if (m.includes("valor")) throw new ValidationError(m, { amount: m });
          if (m.includes("dia do pagamento")) throw new ValidationError(m, { paidAt: m });
        }
        throw error;
      }
      return NextResponse.json(await customerDebtsView(customerId), { status: 201 });
    }, apiErrorResponse);
  },
);
