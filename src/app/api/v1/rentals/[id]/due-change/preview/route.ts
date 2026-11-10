import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readDueChangeInput } from "../due-change-input";
import { dueChangeView } from "../due-change-view";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/due-change/preview?ratePeriod=&weekday=&monthDay=&rate=
 * → {plan{from, bridge{start,end,due,amount}|null, first{…}, uncharged},
 * overdue[{id, dueDate, amount, surcharge, total}], autoBilling}. What "Trocar vencimento" will
 * do — the same function the POST runs. Nothing is saved.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const query = Object.fromEntries(new URL(req.url).searchParams);
    const { plan, overdue, autoBilling } = await dueChangeView(id, readDueChangeInput(query));
    return NextResponse.json({ plan, overdue, autoBilling });
  },
);
