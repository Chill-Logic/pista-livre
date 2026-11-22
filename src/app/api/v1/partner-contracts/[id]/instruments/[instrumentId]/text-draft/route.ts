import { NextResponse } from "next/server";
import { container } from "@/infra/container";
import { apiRoute, preflight } from "@/lib/api-v1";
import { toContractDraftDto } from "@/app/api/v1/contract-drafts/contract-draft-dto";
import { requirePartnerStaff } from "../../../../../partners/partner-admin";
import { instrumentOf } from "../../instrument-dto";

export const OPTIONS = preflight;
type Ctx = { params: Promise<{ id: string; instrumentId: string }> };

/**
 * GET /api/v1/partner-contracts/:id/instruments/:instrumentId/text-draft →
 * {draft{id, partnerInstrumentId, html, version, updatedVia, updatedAt,
 * canUndo}, aiEnabled, workable, lockedReason}. The document's LIVING text —
 * the same contract as /text-draft: edited through /contract-drafts/:id by the
 * editor, the chat and MCP, locked with the contract.
 */
export const GET = apiRoute<Ctx>(async (req, { params }) => {
  const staff = await requirePartnerStaff(req);
  const { id, instrumentId } = await params;
  await instrumentOf(id, instrumentId); // 404
  const [draft, aiEnabled, lockedReason] = await Promise.all([
    container.contractDrafts.openForPartnerInstrument(instrumentId, { via: "template", userId: staff.id }),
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
