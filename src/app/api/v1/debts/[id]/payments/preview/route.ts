import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const optNumber = (v: unknown): number | null =>
  v === undefined || v === null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null;

/**
 * POST /api/v1/debts/:id/payments/preview {amount, installment?, surcharge?,
 * discount?} → {surcharge, surchargeAuto, excess, installmentDue, outstanding,
 * amortized, remaining, settles, exceeds}. The SAME math as the POST:
 * `installment` = the plan installment being paid; without a typed
 * `surcharge`, what passes its open value (`excess`) is the fee
 * (`surchargeAuto`). Then what this payment ABATES (amount − surcharge +
 * discount) against today's balance. `exceeds` = the POST refuses it. The
 * screen shows these numbers; it does not split anything. Nothing is saved.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const b = (await readJsonBody(req)) as Record<string, unknown>;
    const preview = await container.debts.previewPayment(id, {
      amount: Number(b.amount) || 0,
      surcharge: optNumber(b.surcharge),
      discount: optNumber(b.discount),
      installment: optNumber(b.installment),
    }); // 404
    return NextResponse.json(preview);
  },
);
