import { NextResponse } from "next/server";
import { monthItemsDto } from "@/app/api/v1/expenses/expense-dto";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/suppliers/:id/months → {items:[{month, items, totals}]}, newest
 * first: every month of the cost from its start (or its oldest record) to this
 * month (or its end). Items have the same shape as /expenses/month. To record
 * a month before the start, POST /expenses with that month — it shows here.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const months = await container.expenses.supplierHistory(id); // 404
    // One receipts query for the whole history, then back into the months.
    const items = await monthItemsDto(months.flatMap((m) => m.items));
    let at = 0;
    return NextResponse.json({
      items: months.map((m) => ({ ...m, items: items.slice(at, (at += m.items.length)) })),
    });
  },
);
