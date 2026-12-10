import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readTemplateBody, toContractTemplateDetailDto } from "../contract-template-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/contract-templates/:id → the template + `bodyHtml` (raw, with the
 * `{{vars}}` and the `{{{caucaoClause}}}` slot) and `caucaoClauses`
 * ({ <CautionType>: html }). Raw HTML: the client sanitizes before rendering.
 */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const t = await container.contractTemplates.getById(id); // 404 if missing
    return NextResponse.json(toContractTemplateDetailDto(t));
  },
);

/**
 * PUT /api/v1/contract-templates/:id (same body as POST; replaces) → detail.
 * Every save BUMPS `version`: contracts already issued keep their own snapshot.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    const body = (await readJsonBody(req)) as Record<string, unknown>;
    const t = await container.contractTemplates.update(id, readTemplateBody(body));
    return NextResponse.json(toContractTemplateDetailDto(t));
  },
);

/**
 * DELETE /api/v1/contract-templates/:id → 204. Issued contracts keep their
 * snapshot (they just lose the link to the template).
 */
export const DELETE = apiRoute<{ params: Promise<{ id: string }> }>(
  async (req, { params }) => {
    await requireBearerStaff(req);
    const { id } = await params;
    await container.contractTemplates.delete(id);
    return new Response(null, { status: 204 });
  },
);
