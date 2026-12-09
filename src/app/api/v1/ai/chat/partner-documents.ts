import { instrumentTitle } from "@/core/partners/partner.entity";
import { container } from "@/infra/container";
import type { PartnerDocumentRef } from "./partner-documents-context";

/** The contract's draft and every term's draft (opened from the base text when new). */
export async function loadPartnerDocuments(partnerContractId: string, userId: string): Promise<PartnerDocumentRef[]> {
  const actor = { via: "template" as const, userId };
  const [contract, instruments] = await Promise.all([
    container.contractDrafts.openForPartnerContract(partnerContractId, actor),
    container.partners.listInstruments(partnerContractId),
  ]);
  const terms = await Promise.all(
    instruments.map(async (instrument) => ({
      title: instrumentTitle(instrument),
      draftId: (await container.contractDrafts.openForPartnerInstrument(instrument.id, actor)).id,
    })),
  );
  return [{ title: "Contrato", draftId: contract.id }, ...terms];
}
