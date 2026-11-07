import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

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
    return NextResponse.json({
      id: t.id,
      name: t.name,
      slug: t.slug,
      version: t.version,
      active: t.active,
      bodyHtml: t.bodyHtml,
      caucaoClauses: t.caucaoClauses,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    });
  },
);
