import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { userRef } from "../landing-dto";

export const OPTIONS = preflight;

/** GET /api/v1/landing/versions → {items[{id, publishedAt, publishedBy}]} (newest first, up to 30). */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const versions = await container.landing.versions();
  const items = await Promise.all(
    versions.map(async (v) => ({ id: v.id, publishedAt: v.publishedAt, publishedBy: await userRef(v.publishedByUserId) })),
  );
  return NextResponse.json({ items });
});
