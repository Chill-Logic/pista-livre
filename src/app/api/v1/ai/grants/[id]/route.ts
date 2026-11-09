import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { requestMeta } from "@/lib/oauth/http";

export const OPTIONS = preflight;

/**
 * DELETE /api/v1/ai/grants/:id → 204. Revokes an app's authorization and every
 * token of it, at once. Admin: anyone's; a person: only their own (403).
 * Audited.
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  await container.oauth.revokeGrant(id, { userId: staff.id, isAdmin: staff.role === "ADMIN" });
  await container.aiPermissions.audit({
    channel: "admin", method: "grant.revoke", userId: staff.id, grantId: id, ...requestMeta(req), ok: true,
  });
  return new Response(null, { status: 204 });
});
