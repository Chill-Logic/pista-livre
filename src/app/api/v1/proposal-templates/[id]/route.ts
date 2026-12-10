import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readProposalTemplateBody, toProposalTemplateDetail } from "../proposal-template-dto";

export const OPTIONS = preflight;

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/proposal-templates/:id → {id, name, slug, version, active, bodyHtml, clauses[{key, label, html}], createdAt, updatedAt}. */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(toProposalTemplateDetail(await container.proposalTemplates.getById(id)));
});

/** PUT /api/v1/proposal-templates/:id (same body as POST; replaces) → detail. Already-issued proposals keep their frozen snapshot. */
export const PUT = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const t = await container.proposalTemplates.update(id, readProposalTemplateBody(body));
  return NextResponse.json(toProposalTemplateDetail(t));
});

/** DELETE /api/v1/proposal-templates/:id → 204. */
export const DELETE = apiRoute<Ctx>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  await container.proposalTemplates.delete(id);
  return new Response(null, { status: 204 });
});
