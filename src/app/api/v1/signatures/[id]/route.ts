import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toSignatureDetail } from "../signature-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/signatures/:id → item + message, remindInterval, autoClose,
 * provider, blockers[] (only for DRAFT: what still prevents sending) and
 * signers[{id, name, email, phone, documentation (CPF), order, role, notify,
 * status, signedAt, customerId, userId}]. No provider ids, no provider config.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const request = await container.signatureRequests.getOrFail(id);
    const doc = await container.documents.findById(request.documentId);
    return NextResponse.json(toSignatureDetail(request, doc ?? undefined));
  },
);
