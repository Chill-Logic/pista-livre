import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readClauses, readInputs, readTarget } from "../proposal-write";

export const OPTIONS = preflight;

/**
 * POST /api/v1/proposals/draft {leadId? | recipient{name, phone?, email?},
 * templateId, inputs{vehicleId?, rate?, ratePeriod?, cautionTotal?, startDate?,
 * notes?}, clauses[]} → {html}. The merged HTML for the editor — nothing is
 * saved. Raw HTML: sanitize before rendering.
 */
export const POST = apiRoute(async (req) => {
  await requireBearerStaff(req);
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const { html } = await container.proposals.buildDraft({
    target: readTarget(body),
    templateId: String(body.templateId ?? ""),
    inputs: readInputs(body),
    selectedClauses: readClauses(body),
  });
  return NextResponse.json({ html });
});
