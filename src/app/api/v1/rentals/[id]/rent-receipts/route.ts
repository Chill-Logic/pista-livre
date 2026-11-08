import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { isoDate, money, optText, readJson } from "@/app/api/v1/charges/charge-write";
import { rentalBillingView } from "../billing/billing-view";

export const OPTIONS = preflight;

/**
 * POST /api/v1/rentals/:id/rent-receipts {amount, receivedAt, notes?} → 201
 * billing. IK. A pix that fell in OUR account, as on the bank statement (value
 * + day only). The settlement is DERIVED: redistributed from the oldest open
 * MANUAL rent charge forward (Asaas and hand-settled ones untouched); what's
 * left is `receipts.credit`, which pays the next charge generated. Income only.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      const body = await readJson(req);
      await container.rentReceipts.register({
        rentalId: id,
        amount: money(body.amount, "amount", "Informe o valor do pix"),
        receivedAt: isoDate(body.receivedAt, "receivedAt", "Informe o dia do pix"),
        notes: optText(body.notes),
        createdByUserId: staff.id,
      });
      return NextResponse.json(await rentalBillingView(id), { status: 201 });
    }, apiErrorResponse);
  },
);
