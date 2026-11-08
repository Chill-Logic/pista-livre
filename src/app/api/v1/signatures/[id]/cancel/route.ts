import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { signatureDetailById } from "../../signature-write";

export const OPTIONS = preflight;

/** POST /api/v1/signatures/:id/cancel → detail (CANCELED; the envelope is canceled at the provider too). */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.signatureRequests.cancel(id);
    return NextResponse.json(await signatureDetailById(id));
  },
);
