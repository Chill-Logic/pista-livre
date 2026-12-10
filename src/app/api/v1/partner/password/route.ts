import { container } from "@/infra/container";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight, requireBearerPartner } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * PUT /api/v1/partner/password {currentPassword, newPassword (≥ 8)} → 204.
 * Every session ends (log in again with the new password).
 */
export const PUT = apiRoute(async (req) => {
  const session = await requireBearerPartner(req, { write: true });
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  await container.partners.changePassword(session.id, {
    currentPassword: typeof body.currentPassword === "string" ? body.currentPassword : "",
    newPassword: typeof body.newPassword === "string" ? body.newPassword : "",
  });
  return new Response(null, { status: 204 });
});
