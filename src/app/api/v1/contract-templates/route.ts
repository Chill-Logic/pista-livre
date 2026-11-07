import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** GET /api/v1/contract-templates → { items: [{id, name, slug, version, active, createdAt, updatedAt}] } */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const templates = await container.contractTemplates.list();
  return NextResponse.json({
    items: templates.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      version: t.version,
      active: t.active,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    })),
  });
});
