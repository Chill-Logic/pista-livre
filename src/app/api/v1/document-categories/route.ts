import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { parseOwnerType } from "../documents/document-write";

export const OPTIONS = preflight;

/** GET /api/v1/document-categories?ownerType= → { items: [{id, name, slug}] } (the "espécies" of that owner). */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const ownerType = parseOwnerType(new URL(req.url).searchParams.get("ownerType"));
  const items = await container.documentCategories.listForOwner(ownerType);
  return NextResponse.json({
    items: items.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
  });
});
