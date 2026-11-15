import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { idempotent } from "@/lib/api-idempotency";
import { apiErrorResponse, apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { signatureDetailById } from "../../signature-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/signatures/:id/send → detail. IK. The only call that talks to
 * the provider (Clicksign): creates the envelope and notifies the signers. The
 * core re-checks the `blockers` server-side (422 listing them). Provider
 * refusing → 502.
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    const staff = await requireBearerStaff(req);
    const { id } = await params;
    return idempotent(req, staff.id, async () => {
      await container.signatureRequests.send(id);
      await container.signatureRequests.recordSender(id, staff.id);
      return NextResponse.json(await signatureDetailById(id));
    }, apiErrorResponse);
  },
);
