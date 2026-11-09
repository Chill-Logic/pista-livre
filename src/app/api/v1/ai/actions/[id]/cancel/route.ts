import { cancelAction } from "@/lib/ai-tools/actions";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";

export const OPTIONS = preflight;

/** POST /api/v1/ai/actions/:id/cancel → 204. Drops a proposed write (only who asked). Audited. */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await cancelAction(id, staff.id, requestMeta(req));
  return new Response(null, { status: 204 });
});
