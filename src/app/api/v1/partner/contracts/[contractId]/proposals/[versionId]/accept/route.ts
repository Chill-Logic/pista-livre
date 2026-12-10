import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ contractId: string; versionId: string }> };

/**
 * POST /api/v1/partner/contracts/:contractId/proposals/:versionId/accept →
 * {id, number, status, decidedAt}. The partner accepts the pending version
 * (recorded with date, IP and browser). Changed since it was sent → 422.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req, { write: true });
  const { contractId, versionId } = await params;
  const meta = requestMeta(req);
  const v = await container.partnerProposals.accept(session.id, contractId, versionId, {
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
  });
  return NextResponse.json({ id: v.id, number: v.number, status: v.status, decidedAt: v.decidedAt });
});
