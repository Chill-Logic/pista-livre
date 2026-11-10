import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { toLandingDto } from "./landing-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/landing → {draft, published, draftUpdatedAt, draftUpdatedBy,
 * publishedAt, publishedBy, hasUnpublishedChanges}. The home page, created
 * empty the first time.
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json(await toLandingDto(await container.landing.getHome()));
});
