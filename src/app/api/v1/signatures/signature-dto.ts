import type { Document } from "@/core/documents/document.entity";
import {
  signatureBlockers,
  type SignatureRequest,
} from "@/core/signatures/signature-request.entity";
import { toDocumentDto } from "../document-dto";

/**
 * A signature request as the list shows it. `document` null = the PDF is gone.
 * Provider ids (envelope/document/signer `externalId`) never leave: they are
 * handles into the provider account, not something the SPA needs.
 */
export function toSignatureItem(r: SignatureRequest, doc: Document | undefined) {
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    source: r.source,
    signerCount: r.signers.length,
    signedCount: r.signers.filter((s) => s.status === "SIGNED").length,
    document: doc
      ? { ...toDocumentDto(doc), ownerType: doc.ownerType, ownerId: doc.ownerId }
      : null,
    deadlineAt: r.deadlineAt,
    sentAt: r.sentAt,
    signedAt: r.signedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

/** List item + settings, what still blocks sending (DRAFT) and each signer. */
export function toSignatureDetail(r: SignatureRequest, doc: Document | undefined, attached: Document[] = []) {
  return {
    ...toSignatureItem(r, doc),
    /** Other PDFs that go in the same envelope (e.g. the contribution term with the partner contract). */
    attachments: attached.map((d) => toDocumentDto(d)),
    message: r.message,
    remindInterval: r.remindInterval,
    autoClose: r.autoClose,
    provider: r.provider,
    blockers: r.status === "DRAFT" ? signatureBlockers(r) : [],
    signers: r.signers.map((s) => ({
      id: s.id,
      name: s.name,
      email: s.email,
      phone: s.phone,
      documentation: s.documentation,
      order: s.order,
      role: s.role,
      notify: s.notify,
      status: s.status,
      signedAt: s.signedAt,
      customerId: s.customerId,
      userId: s.userId,
    })),
  };
}
