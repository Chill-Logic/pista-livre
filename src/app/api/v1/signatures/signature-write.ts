import {
  SIGNER_CHANNELS,
  SIGNER_ROLES,
  type SignerChannel,
  type SignerInput,
  type SignerRole,
} from "@/core/signatures/signature-request.entity";
import { ValidationError } from "@/core/shared/errors";
import { container } from "@/infra/container";
import { toSignatureDetail } from "./signature-dto";

/** The request as GET /signatures/:id shows it — the body of every write. */
export async function signatureDetailById(id: string) {
  const request = await container.signatureRequests.getOrFail(id);
  const [doc, attached] = await Promise.all([
    container.documents.findById(request.documentId),
    container.documents.byIds(request.attachedDocumentIds),
  ]);
  return toSignatureDetail(request, doc ?? undefined, attached);
}

/**
 * `signers[]` (the WHOLE list, like the gestão form) → core input. Position is
 * the signing order when `order` is absent; a blank row is ignored. Errors per
 * row as `signers.<i>.<field>`.
 */
export function readSigners(value: unknown): SignerInput[] {
  if (!Array.isArray(value)) {
    throw new ValidationError("Dados inválidos", { signers: "Informe a lista de signatários" });
  }
  return value
    .map((raw, i) => {
      const s = (raw ?? {}) as Record<string, unknown>;
      const str = (v: unknown) => (v == null ? "" : String(v).trim());
      const role = (str(s.role) || "SIGN").toUpperCase();
      const notify = (str(s.notify) || "EMAIL").toUpperCase();
      if (!(SIGNER_ROLES as readonly string[]).includes(role)) {
        throw new ValidationError("Dados inválidos", { [`signers.${i}.role`]: "Papel inválido" });
      }
      if (!(SIGNER_CHANNELS as readonly string[]).includes(notify)) {
        throw new ValidationError("Dados inválidos", { [`signers.${i}.notify`]: "Canal inválido" });
      }
      return {
        name: str(s.name),
        email: str(s.email),
        phone: str(s.phone) || null,
        documentation: str(s.documentation) || null,
        order: Number(s.order ?? i + 1) || i + 1,
        role: role as SignerRole,
        notify: notify as SignerChannel,
        customerId: str(s.customerId) || null,
        userId: str(s.userId) || null,
      };
    })
    .filter((s) => s.name || s.email);
}
