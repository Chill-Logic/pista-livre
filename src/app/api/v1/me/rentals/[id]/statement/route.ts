import { NextResponse } from "next/server";
import { apiRoute, preflight, requireBearerCustomer } from "@/lib/api-v1";
import { statementView } from "@/app/api/v1/statements/statement-view";
import { ownRental } from "../../../me-dto";

export const OPTIONS = preflight;

/** GET /api/v1/me/rentals/:id/statement?from=&through=&mode= — the same statement, only on the customer's own rental (else 404). */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const customer = await requireBearerCustomer(req);
    const { id } = await params;
    await ownRental(id, customer.id);
    return NextResponse.json(await statementView(id, new URL(req.url)));
  },
);
