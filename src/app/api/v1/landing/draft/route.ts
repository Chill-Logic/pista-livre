import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toLandingDto } from "../landing-dto";

export const OPTIONS = preflight;

/** PUT /api/v1/landing/draft {data} → the landing (the editor's JSON, up to 1 MB). */
export const PUT = apiRoute(async (req) => {
  const staff = await requireBearerStaff(req);
  const body = (await req.json().catch(() => ({}))) as { data?: unknown };
  const page = await container.landing.saveDraft(body.data, staff.id);
  return NextResponse.json(await toLandingDto(page));
});
