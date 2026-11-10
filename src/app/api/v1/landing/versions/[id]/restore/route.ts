import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toLandingDto } from "../../../landing-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/v1/landing/versions/:id/restore → the landing (that version back in the DRAFT; not published). */
export const POST = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(await toLandingDto(await container.landing.restoreVersion(id, staff.id)));
});
