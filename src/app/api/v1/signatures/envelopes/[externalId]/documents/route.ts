import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** GET /api/v1/signatures/envelopes/:externalId/documents → {items[{id, filename, status}]} — to pair each with one of our PDFs. */
export const GET = apiRoute<{ params: Promise<{ externalId: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { externalId } = await params;
    return NextResponse.json({
      items: await container.signatureRequests.listEnvelopeDocuments(externalId),
    });
  },
);
