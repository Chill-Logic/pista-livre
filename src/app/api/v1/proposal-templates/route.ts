import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readProposalTemplateBody, toProposalTemplateDetail } from "./proposal-template-dto";

export const OPTIONS = preflight;

/**
 * GET /api/v1/proposal-templates?active=all → {items[{id, name, version,
 * active, clauses[{key, label}]}]}: the ACTIVE templates to issue from (with
 * their optional clauses — what POST /proposals/draft's `clauses` picks);
 * `?active=all` = every template (the models screen).
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const all = new URL(req.url).searchParams.get("active") === "all";
  const templates = all
    ? await container.proposalTemplates.list()
    : await container.proposalTemplates.listActive();
  return NextResponse.json({
    items: templates.map((t) => ({
      id: t.id,
      name: t.name,
      version: t.version,
      active: t.active,
      clauses: t.clauses.map((c) => ({ key: c.key, label: c.label })),
    })),
  });
});

/**
 * POST /api/v1/proposal-templates {name, bodyHtml (with `{{vars}}` and the
 * clauses slot), clauses[{label, html}], active?} → 201 detail. Clause keys come
 * from the labels (never typed). Variables: GET /proposal-templates/variables.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const t = await container.proposalTemplates.create(readProposalTemplateBody(body));
  return NextResponse.json(toProposalTemplateDetail(t), { status: 201 });
});
