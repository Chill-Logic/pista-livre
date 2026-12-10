import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readTemplateBody, toContractTemplateDetailDto } from "./contract-template-dto";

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

/**
 * POST /api/v1/contract-templates {name, bodyHtml, caucaoClauses{FIXED, WEEKLY,
 * INSTALLMENTS}, active?} → 201 + detail (version 1). Same name as another
 * template → 409.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const t = await container.contractTemplates.create(readTemplateBody(body));
  return NextResponse.json(toContractTemplateDetailDto(t), { status: 201 });
});
