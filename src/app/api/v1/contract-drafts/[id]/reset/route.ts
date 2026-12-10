import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readVersion, toContractDraftDto } from "../../contract-draft-dto";

export const OPTIONS = preflight;

/**
 * POST /api/v1/contract-drafts/:id/reset {version} → draft merged again from
 * the template, with today's rental data (the old text stays undoable).
 */
export const POST = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const draft = await container.contractDrafts.reset(id, readVersion(body), { via: "editor", userId: staff.id });
  return NextResponse.json(toContractDraftDto(draft));
});
