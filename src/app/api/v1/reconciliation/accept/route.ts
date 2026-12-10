import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * POST /api/v1/reconciliation/accept {bankKey, targetKey, amount, date,
 * payerName?, notifyCustomer?} → 201 {kind}. IK. Accepts a "Pix para
 * conciliar" suggestion AND records which bank line was used: `targetKey`
 * `receipt:<rentalId>` registers the pix on the daily rental, `settle:<paymentId>`
 * settles the charge (Asaas: "recebida em dinheiro" there too; `notifyCustomer`
 * as in POST /charges/:id/settle). `amount`/`date` are the value and day as
 * settled (the pix's, unless the person changed them). The same bank line
 * twice — two clicks, two people, the screen and the assistant — is 409
 * `fields.bankKey`; the line then disappears from the suggestions. Staff.
 */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  return idempotent(req, staff.id, async () => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const result = await container.reconciliation.accept({
      bankKey: typeof body.bankKey === "string" ? body.bankKey : "",
      targetKey: typeof body.targetKey === "string" ? body.targetKey : "",
      amount: Number(body.amount),
      date: typeof body.date === "string" ? body.date.slice(0, 10) : "",
      payerName: typeof body.payerName === "string" ? body.payerName.slice(0, 200) : null,
      notifyCustomer: body.notifyCustomer === true,
      userId: staff.id,
      via: "screen",
    });
    return NextResponse.json(result, { status: 201 });
  }, apiErrorResponse);
});
