import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readSigners, signatureDetailById } from "../../signature-write";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/signatures/:id/signers {signers[{name, email, phone?,
 * documentation? (CPF), order?, role (SIGN|…), notify (EMAIL|WHATSAPP|SMS|NONE),
 * customerId?, userId?}]} → detail. REPLACES the whole list (DRAFT only).
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    await container.signatureRequests.setSigners(id, readSigners(body.signers));
    return NextResponse.json(await signatureDetailById(id));
  },
);
