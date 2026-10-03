import type { ReactNode } from "react";

import { FileViewDownload } from "@/components/molecules/file-view-download";
import { ReimbursementStatusBadge } from "@/components/molecules/reimbursement-status-badge";
import type { Document } from "@/core/documents/document.entity";
import type { ReimbursementRequest } from "@/core/reimbursements/reimbursement.entity";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * A linha de um pedido de reembolso no portal. Usada na home e na locação, para
 * as duas não divergirem.
 *
 * O pedido RECUSADO ganha destaque: é o único estado que exige ação do cliente
 * (corrigir o que faltou e pedir de novo), e ele sumia no meio da lista.
 */
export function ReimbursementCard({
  request,
  documents,
  meta,
  action,
}: {
  request: ReimbursementRequest;
  documents: Document[];
  /** Contexto extra — na home, o código da locação. */
  meta?: string | null;
  /** Botão à direita (ex.: "Pedir de novo" num recusado). */
  action?: ReactNode;
}) {
  const rejected = request.status === "REJECTED";
  return (
    <li
      className={cn(
        "p-3",
        rejected && "border-l-2 border-l-destructive bg-destructive/5",
      )}
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">
            {formatCurrency(request.amount)}
          </p>
          <p className="text-xs text-muted-foreground">
            {formatDateTime(request.createdAt)}
            {meta ? ` · ${meta}` : ""}
          </p>
        </div>
        <ReimbursementStatusBadge status={request.status} />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{request.reason}</p>
      {documents.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Anexos:</span>
          {documents.map((doc) => (
            <FileViewDownload key={doc.id} url={doc.url} filename={doc.filename} />
          ))}
        </div>
      ) : null}
      {rejected && request.staffNote ? (
        <p className="mt-1 text-xs font-medium text-destructive">
          Recusado: {request.staffNote}
        </p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </li>
  );
}
