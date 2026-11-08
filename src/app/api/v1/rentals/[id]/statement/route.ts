import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { statementView } from "@/app/api/v1/statements/statement-view";

export const OPTIONS = preflight;

/**
 * GET /api/v1/rentals/:id/statement?from=&through=&mode=OLDEST|BY_DAY → the
 * customer's rent statement (see statement-view.ts). OLDEST = "saldo devedor"
 * (default), BY_DAY = "dia a dia".
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    return NextResponse.json(await statementView(id, new URL(req.url), true));
  },
);
