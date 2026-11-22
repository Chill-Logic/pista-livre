import type { PartnerContractVersion } from "@/core/partners/partner.entity";
import { container } from "@/infra/container";
import { toDocumentDto } from "@/app/api/v1/document-dto";

/** A proposal version as the gestão shows it (with its PDF). */
export async function versionsDto(versions: PartnerContractVersion[]) {
  const docs = await container.documents.byIds(
    versions.flatMap((v) => [v.documentId, ...v.attachments.map((a) => a.documentId)]),
  );
  const byId = new Map(docs.map((d) => [d.id, d]));
  return versions.map((v) => ({
    id: v.id,
    number: v.number,
    status: v.status,
    createdAt: v.createdAt,
    decidedAt: v.decidedAt,
    decisionNote: v.decisionNote,
    decidedIp: v.decidedIp,
    signatureRequestId: v.signatureRequestId,
    document: byId.has(v.documentId) ? toDocumentDto(byId.get(v.documentId)!) : null,
    /** The contract's other documents frozen with this version (e.g. the contribution term). */
    attachments: v.attachments.map((a) => ({
      kind: a.kind,
      title: a.title,
      document: byId.has(a.documentId) ? toDocumentDto(byId.get(a.documentId)!) : null,
    })),
  }));
}
