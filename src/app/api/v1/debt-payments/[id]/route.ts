import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { debtDetailDto } from "@/app/api/v1/debts/debt-detail";

export const OPTIONS = preflight;

/**
 * DELETE /api/v1/debt-payments/:id → the debt's detail (the balance comes back).
 * A payment typed wrong — there's no edit, like the gestão: delete and launch
 * again. Its receipts go with it (rows + bucket).
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.documents.deleteByOwner("DEBT_PAYMENT", id);
    const { debtId } = await container.debts.deletePayment(id); // 404
    return NextResponse.json(await debtDetailDto(debtId));
  },
);
