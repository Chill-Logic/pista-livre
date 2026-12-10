import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, issueViewAsPartnerToken, preflight, requireBearerStaff } from "@/lib/api-v1";
import { ForbiddenError } from "@/core/shared/errors";
import { VIEW_AS_MAX_AGE } from "@/lib/api-token";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/partners/:id/view-as → {token, expiresIn}. "Ver como o
 * parceiro" (ADMIN only): a 2-hour partner token that is READ ONLY (every
 * partner write answers 403) and also shows draft contracts, to validate the
 * partner area before he signs. Works even if he has no access yet.
 */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  if (staff.role !== "ADMIN") throw new ForbiddenError("Só o administrador pode ver como o parceiro");
  const { id } = await params;
  const partner = await container.partners.getById(id);
  const token = await issueViewAsPartnerToken(partner.id, staff.id);
  return NextResponse.json({ token, expiresIn: VIEW_AS_MAX_AGE, partner: { id: partner.id, name: partner.name } });
});
