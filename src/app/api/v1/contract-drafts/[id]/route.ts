import { NextResponse } from "next/server";
import { readJsonBody } from "@/lib/read-json-body";
import { container } from "@/infra/container";
import { apiRoute, preflight, requireBearerStaff } from "@/lib/api-v1";
import { readVersion, toContractDraftDto } from "../contract-draft-dto";

export const OPTIONS = preflight;

/** GET /api/v1/contract-drafts/:id → draft {id, rentalId, templateId, html, version, updatedVia, updatedAt, canUndo}. */
export const GET = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  await requireBearerStaff(req);
  const { id } = await params;
  return NextResponse.json(toContractDraftDto(await container.contractDrafts.get(id)));
});

/**
 * PUT /api/v1/contract-drafts/:id {html, version} → draft (version + 1; same
 * text = unchanged). The editor's autosave. `version` is the one it read:
 * someone (the chat, an MCP client, another tab) saved since → 409, and the
 * editor reloads the new text.
 */
export const PUT = apiRoute<{ params: Promise<{ id: string }> }>(async (req, { params }) => {
  const staff = await requireBearerStaff(req);
  const { id } = await params;
  const body = (await readJsonBody(req)) as Record<string, unknown>;
  const draft = await container.contractDrafts.save(id, String(body.html ?? ""), readVersion(body), {
    via: "editor",
    userId: staff.id,
  });
  return NextResponse.json(toContractDraftDto(draft));
});
