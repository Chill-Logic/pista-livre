import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toLandingDto } from "../landing-dto";

export const OPTIONS = preflight;

/** POST /api/v1/landing/publish → the landing (the draft goes live; a version is kept). 422 without draft. */
export const POST = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  return NextResponse.json(await toLandingDto(await container.landing.publish(staff.id)));
});
