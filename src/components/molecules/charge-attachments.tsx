import { Paperclip } from "lucide-react";

import { DeleteDocumentButton } from "@/components/molecules/delete-document-button";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import {
  FILE_ACCEPT,
  type Document,
  type DocumentOwnerType,
} from "@/core/documents/document.entity";

/**
 * Anexos de uma cobrança (comprovante de pix, recibo, nota). São o que prova um
 * pagamento quando ele NÃO passou pelo Asaas — ali não há fatura do gateway
 * para servir de prova.
 *
 * Fica fora da regra de edição da cobrança de propósito: valor e vencimento
 * travam quando ela é paga, mas **anexar segue liberado** — o comprovante
 * costuma chegar depois do dinheiro.
 *
 * Serve aos dois lados do dinheiro: a cobrança que emitimos (`PAYMENT`), o
 * empréstimo que tomamos (`DEBT`) e o pagamento dele (`DEBT_PAYMENT`) — a
 * mecânica do anexo é a mesma, só muda o dono.
 */
export function ChargeAttachments({
  paymentId,
  documents,
  categories,
  readOnly = false,
  ownerType = "PAYMENT",
}: {
  paymentId: string;
  documents: Document[];
  /** Espécies de anexo do dono. Ausente/readOnly esconde o botão de anexar. */
  categories?: { id: string; name: string }[];
  readOnly?: boolean;
  /**
   * Dono do anexo: a cobrança (default), um empréstimo que tomamos ou o
   * pagamento dele.
   */
  ownerType?: Extract<
    DocumentOwnerType,
    "PAYMENT" | "DEBT" | "DEBT_PAYMENT" | "CUSTOMER_DEBT"
  >;
}) {
  if (readOnly && documents.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 pl-1">
      {documents.map((doc) => (
        <span
          key={doc.id}
          className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/40 py-0.5 pl-2 pr-0.5 text-xs"
        >
          <Paperclip className="h-3 w-3 shrink-0 text-muted-foreground" />
          <span className="truncate" title={doc.filename}>
            {doc.filename}
          </span>
          <FileViewDownload url={doc.url} filename={doc.filename} />
          {readOnly ? null : (
            <DeleteDocumentButton
              documentId={doc.id}
              ownerType={ownerType}
              ownerId={paymentId}
            />
          )}
        </span>
      ))}
      {readOnly || !categories ? null : (
        <DocumentUploadDialog
          ownerType={ownerType}
          ownerId={paymentId}
          accept={FILE_ACCEPT}
          categories={categories}
          allowSignable={false}
          buttonLabel={documents.length ? "Anexar mais" : "Anexar comprovante"}
          buttonVariant="outline"
          buttonSize="sm"
          title={ownerType === "DEBT" ? "Anexar ao empréstimo" : "Anexar ao pagamento"}
          description={
            ownerType === "DEBT"
              ? "Contrato, nota promissória, comprovante — o que formaliza este empréstimo."
              : "Comprovante do pix, recibo, nota — o que prova este pagamento."
          }
        />
      )}
    </div>
  );
}
