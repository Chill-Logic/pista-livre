import {
  instrumentAllowed,
  PARTNER_INSTRUMENT_KINDS,
  PARTNER_INSTRUMENT_TITLES,
  type PartnerContract,
  type PartnerContractInstrument,
} from "@/core/partners/partner.entity";
import { NotFoundError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";

/**
 * The contract's other documents (e.g. the contribution term): the ones it
 * has, with their latest PDF, and the kinds it could still have.
 */
export async function instrumentsDto(contract: PartnerContract, instruments: PartnerContractInstrument[]) {
  const docs = await container.documents.byIds(instruments.flatMap((i) => (i.documentId ? [i.documentId] : [])));
  const byId = new Map(docs.map((d) => [d.id, d]));
  return {
    items: instruments.map((i) => ({
      id: i.id,
      kind: i.kind,
      title: PARTNER_INSTRUMENT_TITLES[i.kind],
      allowed: instrumentAllowed(i.kind, contract),
      document: i.documentId && byId.has(i.documentId) ? toDocumentDto(byId.get(i.documentId)!) : null,
      generatedAt: i.documentGeneratedAt,
      createdAt: i.createdAt,
    })),
    available: PARTNER_INSTRUMENT_KINDS.filter(
      (kind) => instrumentAllowed(kind, contract) && !instruments.some((i) => i.kind === kind),
    ).map((kind) => ({ kind, title: PARTNER_INSTRUMENT_TITLES[kind] })),
  };
}

/** The instrument, only if it belongs to this contract (404 otherwise). */
export async function instrumentOf(contractId: string, instrumentId: string) {
  const instruments = await container.partners.listInstruments(contractId);
  const instrument = instruments.find((i) => i.id === instrumentId);
  if (!instrument) throw new NotFoundError("Documento do contrato", instrumentId);
  return instrument;
}
