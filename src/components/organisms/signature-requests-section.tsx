import Link from "next/link";
import { PenLine } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { SignatureStatusBadge } from "@/components/molecules/signature-status-badge";
import { SignaturesLiveRefresh } from "@/components/molecules/signatures-live-refresh";
import { formatDate } from "@/lib/format";
import type { SignatureRequest } from "@/core/signatures/signature-request.entity";

/**
 * Pedidos de assinatura de um dono (locação, cliente…). Renderiza o que a
 * página buscou — a consulta é `signatureRequests.listByOwner`, que resolve
 * pelos documentos daquele dono.
 */
export function SignatureRequestsSection({
  requests,
  emptyHint,
}: {
  requests: SignatureRequest[];
  emptyHint: string;
}) {
  return (
    <Card>
      <SignaturesLiveRefresh />
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle>Assinaturas</CardTitle>
        <Button asChild variant="outline">
          <Link href="/gestao/assinaturas">Ver todas</Link>
        </Button>
      </CardHeader>
      <CardContent>
        {requests.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyHint}</p>
        ) : (
          <ul className="divide-y divide-border">
            {requests.map((request) => (
              <li key={request.id}>
                <Link
                  href={`/gestao/assinaturas/${request.id}`}
                  className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-muted/50"
                >
                  <PenLine className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {request.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {signerSummary(request)} ·{" "}
                      {request.sentAt
                        ? `enviado em ${formatDate(request.sentAt)}`
                        : `criado em ${formatDate(request.createdAt)}`}
                    </p>
                  </div>
                  <SignatureStatusBadge status={request.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** "2 de 3 assinaram" enquanto corre; só a contagem quando ainda é rascunho. */
function signerSummary(request: SignatureRequest): string {
  const total = request.signers.length;
  if (!total) return "sem signatários";
  if (request.status === "DRAFT") {
    return total === 1 ? "1 signatário" : `${total} signatários`;
  }
  const signed = request.signers.filter((s) => s.status === "SIGNED").length;
  return `${signed} de ${total} assinaram`;
}
