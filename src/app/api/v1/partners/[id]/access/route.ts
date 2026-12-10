import { container } from "@/infra/container";
import { readJsonBody } from "@/lib/read-json-body";
import { apiRoute, preflight } from "@/lib/api-v1";
import { requirePartnerStaff } from "../../partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * PUT /api/v1/partners/:id/access {password (≥ 8)} → 204. Gives or resets the
 * partner's access to app.parceiro (login = the partner's e-mail); every open
 * session of theirs ends.
 */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as { password?: unknown };
  await container.partners.setPassword(id, { password: typeof body.password === "string" ? body.password : "" });
  return new Response(null, { status: 204 });
});

/** DELETE /api/v1/partners/:id/access → 204. Removes the access; sessions end at once. */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requirePartnerStaff(req);
  const { id } = await params;
  await container.partners.revokeAccess(id);
  return new Response(null, { status: 204 });
});
