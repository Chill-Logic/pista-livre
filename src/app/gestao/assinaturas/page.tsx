import Link from "next/link";
import { FileSignature } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { Card } from "@/components/atoms/card";
import { SignatureStatusBadge } from "@/components/molecules/signature-status-badge";
import { SignaturesLiveRefresh } from "@/components/molecules/signatures-live-refresh";
import { container } from "@/infra/container";
import { formatDate } from "@/lib/format";
import { DOCUMENT_OWNER_LABELS } from "@/lib/labels";
import type { SignatureRequest } from "@/core/signatures/signature-request.entity";

/**
 * Hub de documentos assináveis. Os rascunhos vêm primeiro de propósito: é a
 * fila de trabalho do emissor (o que ainda depende dele), enquanto o resto é
 * acompanhamento.
 */
const GROUPS = [
  { status: "DRAFT" as const, title: "Rascunhos", hint: "Configure e solicite a assinatura" },
  { status: "SENT" as const, title: "Aguardando assinatura", hint: "Já estão com os signatários" },
  { status: "SIGNED" as const, title: "Assinados", hint: null },
  { status: "REFUSED" as const, title: "Recusados", hint: null },
  { status: "CANCELED" as const, title: "Cancelados", hint: null },
];

export default async function SignaturesPage() {
  const [requests, docs] = await Promise.all([
    container.signatureRequests.list(),
    container.documents.listAll(),
  ]);

  const docById = new Map(docs.map((d) => [d.id, d]));
  const context = (request: SignatureRequest): string => {
    const doc = docById.get(request.documentId);
    if (!doc) return "Documento removido";
    return DOCUMENT_OWNER_LABELS[doc.ownerType] ?? doc.ownerType;
  };

  return (
    <div className="space-y-6">
      <SignaturesLiveRefresh />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">Assinaturas</h1>
          <p className="text-sm text-muted-foreground">
            Documentos assináveis. Tudo é configurado aqui antes de ir para o
            provedor — o envio só acontece quando você solicitar.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/gestao/assinaturas/vincular">Vincular envelope</Link>
        </Button>
      </div>

      {requests.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          Nenhum documento assinável ainda. Marque{" "}
          <strong className="font-medium">Assinável</strong> ao anexar um PDF, ou
          use &ldquo;Tornar assinável&rdquo; num PDF já anexado.
        </Card>
      ) : (
        GROUPS.map(({ status, title, hint }) => {
          const items = requests.filter((r) => r.status === status);
          if (!items.length) return null;
          return (
            <section key={status} className="space-y-2">
              <div className="flex items-baseline gap-2">
                <h2 className="text-sm font-semibold">{title}</h2>
                <span className="text-xs text-muted-foreground">
                  {items.length}
                  {hint ? ` · ${hint}` : ""}
                </span>
              </div>
              <Card className="divide-y divide-border overflow-hidden">
                {items.map((request) => (
                  <Link
                    key={request.id}
                    href={`/gestao/assinaturas/${request.id}`}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                  >
                    <FileSignature className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {request.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {context(request)} ·{" "}
                        {request.signers.length === 1
                          ? "1 signatário"
                          : `${request.signers.length} signatários`}{" "}
                        · criado em {formatDate(request.createdAt)}
                      </p>
                    </div>
                    <SignatureStatusBadge status={request.status} />
                  </Link>
                ))}
              </Card>
            </section>
          );
        })
      )}
    </div>
  );
}
