import { container } from "@/infra/container";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ contractId: string; versionId: string }> };

/** POST /api/v1/partner/contracts/:contractId/proposals/:versionId/reject {note} → 204. The partner refuses, saying why. */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const session = await requireBearerPartner(req, { write: true });
  const { contractId, versionId } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const meta = requestMeta(req);
  await container.partnerProposals.reject(session.id, contractId, versionId, String(body.note ?? ""), {
    ip: meta.ip ?? null,
    userAgent: meta.userAgent ?? null,
  });
  return new Response(null, { status: 204 });
});
