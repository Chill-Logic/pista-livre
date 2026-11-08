import { NextResponse } from "next/server";
import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { rentalBillingView } from "../../billing/billing-view";

export const OPTIONS = preflight;

/** DELETE /api/v1/rentals/:id/rent-receipts/:receiptId → billing. The settlements it gave are redone without it. */
export const DELETE = apiRoute<{ params: Promise<{ id: string; receiptId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id, receiptId } = await params;
    const { receipts } = await container.rentReceipts.listForRental(id);
    if (!receipts.some((r) => r.id === receiptId)) throw new NotFoundError("Pix", receiptId);
    await container.rentReceipts.remove(receiptId);
    return NextResponse.json(await rentalBillingView(id));
  },
);
