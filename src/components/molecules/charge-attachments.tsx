import { Paperclip } from "lucide-react";

import { DeleteDocumentButton } from "@/components/molecules/delete-document-button";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { FILE_ACCEPT, type Document } from "@/core/documents/document.entity";

/**
 * Anexos de uma cobrança (comprovante de pix, recibo, nota). São o que prova um
 * pagamento quando ele NÃO passou pelo Asaas — ali não há fatura do gateway
 * para servir de prova.
 *
 * Fica fora da regra de edição da cobrança de propósito: valor e vencimento
 * travam quando ela é paga, mas **anexar segue liberado** — o comprovante
 * costuma chegar depois do dinheiro.
 */
export function ChargeAttachments({
  paymentId,
  documents,
  categories,
  readOnly = false,
}: {
  paymentId: string;
  documents: Document[];
  /** Espécies de anexo (PAYMENT). Ausente/readOnly esconde o botão de anexar. */
  categories?: { id: string; name: string }[];
  readOnly?: boolean;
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
              ownerType="PAYMENT"
              ownerId={paymentId}
            />
          )}
        </span>
      ))}
      {readOnly || !categories ? null : (
        <DocumentUploadDialog
          ownerType="PAYMENT"
          ownerId={paymentId}
          accept={FILE_ACCEPT}
          categories={categories}
          allowSignable={false}
          buttonLabel={documents.length ? "Anexar mais" : "Anexar comprovante"}
          buttonVariant="outline"
          buttonSize="sm"
          title="Anexar ao pagamento"
          description="Comprovante do pix, recibo, nota — o que prova este pagamento."
        />
      )}
    </div>
  );
}
