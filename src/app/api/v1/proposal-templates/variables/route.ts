import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";

export const OPTIONS = preflight;

/** GET /api/v1/proposal-templates/variables → the proposal editor's variable catalog (same shape as /contract-templates/variables). */
export const GET = apiRoute(async (req) => {
  await requireBearerStaff(req);
  return NextResponse.json(container.proposals.describeVariables());
});
