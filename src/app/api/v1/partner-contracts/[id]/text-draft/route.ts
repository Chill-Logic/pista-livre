import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { toContractDraftDto } from "@/app/api/v1/contract-drafts/contract-draft-dto";
import { requirePartnerStaff } from "../../../partners/partner-admin";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/partner-contracts/:id/text-draft → {draft: {id, partnerContractId,
 * html, version, updatedVia, updatedAt, canUndo}, aiEnabled, workable,
 * lockedReason}. The contract's LIVING text, saved on the server (created
 * from the base text and the terms the first time): the editor autosaves it
 * through /contract-drafts/:id, the chat and MCP edit the same text, and
 * `contract_draft.updated` reloads the screen. `workable` = still a draft with
 * nothing sent (otherwise `lockedReason` says why it is read-only).
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requirePartnerStaff(req);
  const { id } = await params;
  await container.partners.getContract(id); // 404
  const [draft, aiEnabled, lockedReason] = await Promise.all([
    container.contractDrafts.openForPartnerContract(id, { via: "template", userId: staff.id }),
    container.contractAssistant.isEnabled(),
    container.partnerProposals.assertWorkable(id).then(
      () => null,
      (error: unknown) => (error instanceof Error ? error.message : "Contrato travado"),
    ),
  ]);
  return NextResponse.json({
    draft: toContractDraftDto(draft),
    aiEnabled,
    workable: lockedReason === null,
    lockedReason,
  });
});
