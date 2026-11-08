import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { signatureDetailById } from "../../signature-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/signatures/:id/confirm-signed → detail. MANUAL confirmation (the
 * contract signed on paper/WhatsApp): same effect as the provider's webhook —
 * rental → SIGNED, the registration becomes a customer, the lead is won.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    await container.signatureRequests.confirmSignedManually(id, staff.id);
    return NextResponse.json(await signatureDetailById(id));
  },
);
