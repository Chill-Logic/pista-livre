import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/**
 * GET /api/v1/contract-templates/variables → the editor's variable catalog
 * (`VariableCatalogDto`: groups[{key, label, variables[], rawVariables[]}],
 * slots[]) — the same object the gestão's template editor gets, for "inserir
 * variável".
 */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json(container.contracts.describeVariables());
});
