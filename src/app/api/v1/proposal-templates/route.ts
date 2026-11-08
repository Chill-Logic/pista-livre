import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/proposal-templates → {items[{id, name, version, clauses[{key,
 * label}]}]}: the ACTIVE proposal templates to issue from, with their optional
 * clauses (what POST /proposals/draft's `clauses` picks).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const templates = await container.proposalTemplates.listActive();
  return NextResponse.json({
    items: templates.map((t) => ({
      id: t.id,
      name: t.name,
      version: t.version,
      clauses: t.clauses.map((c) => ({ key: c.key, label: c.label })),
    })),
  });
});
