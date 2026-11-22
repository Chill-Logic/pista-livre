import type { ContractDraft } from "@/core/contract-drafts/contract-draft.entity";

/** The draft as the editor sees it (the history stays server-side: only whether it can undo). */
export function toContractDraftDto(d: ContractDraft) {
  return {
    id: d.id,
    rentalId: d.rentalId,
    templateId: d.templateId,
    partnerContractId: d.partnerContractId,
    partnerInstrumentId: d.partnerInstrumentId,
    html: d.html,
    version: d.version,
    updatedVia: d.updatedVia,
    updatedAt: d.updatedAt,
    canUndo: d.history.length > 0,
  };
}

export const readVersion = (body: Record<string, unknown>) => {
  const version = Number(body.version);
  return Number.isInteger(version) && version > 0 ? version : -1;
};
