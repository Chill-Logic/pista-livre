import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { parseMonthParam } from "@/lib/partner-statement/account-view";
import { registerPartnerPayout } from "@/infra/partners/partner-account-source";
import { requirePartnerStaff } from "../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

const body = z.object({
  month: z.string(),
  amount: z.coerce.number().positive("Informe o valor pago"),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida"),
  notes: z.string().max(500).nullish(),
});

/**
 * POST /api/v1/partner-contracts/:id/payouts {month: "AAAA-MM", amount,
 * paidAt: "AAAA-MM-DD", notes?} → 201 {id, closedMonths}. RECORDS a payout
 * paid outside the system (it moves no money) and closes every ended month up
 * to `month`. Receipts: POST /documents with ownerType PARTNER_PAYOUT_PAYMENT.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requirePartnerStaff(req);
  const { id } = await params;
  const input = body.parse(await readJsonBody(req));
  const month = parseMonthParam(input.month)!;
  const contract = await container.partners.getContract(id);
  const result = await registerPartnerPayout(
    contract,
    { ...month, amount: input.amount, paidAt: input.paidAt, notes: input.notes ?? null },
    staff.id,
  );
  return NextResponse.json(result, { status: 201 });
});
