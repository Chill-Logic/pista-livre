import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { paymentAmortization } from "@/core/debts/debt.entity";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * POST /api/v1/debts/:id/payments/preview {amount, surcharge?, discount?} →
 * {outstanding, amortized, remaining, settles, exceeds}. "Sobra R$ x em aberto
 * depois deste pagamento": what this payment ABATES (amount − surcharge +
 * discount — fine/interest doesn't pay the debt down, a discount does) against
 * today's balance. `exceeds` = would abate more than what's left (the POST
 * refuses it). Nothing is saved.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const debt = await container.debts.getById(id); // 404
    const b = (await readJsonBody(req)) as Record<string, unknown>;
    const amortized = paymentAmortization({
      amount: Number(b.amount) || 0,
      surcharge: Number(b.surcharge) || 0,
      discount: Number(b.discount) || 0,
    });
    const outstanding = debt.balance.outstanding;
    const remaining = round2(outstanding - amortized);
    return NextResponse.json({
      outstanding,
      amortized,
      remaining: Math.max(0, remaining),
      settles: remaining <= 0.01,
      exceeds: amortized > outstanding + 0.01,
    });
  },
);
