import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Card } from "@/components/atoms/card";
import { Breadcrumbs } from "@/components/molecules/breadcrumbs";
import {
  LinkEnvelopeDialog,
  type LinkableDocument,
  type RemoteDocument,
} from "@/components/organisms/link-envelope-dialog";
import { container } from "@/infra/container";
import { formatDate } from "@/lib/format";
import { DOCUMENT_OWNER_LABELS } from "@/lib/labels";
import { isLiveSignatureStatus } from "@/core/signatures/signature-request.entity";

const STATUS_FILTERS = [
  { value: "closed", label: "Assinados" },
  { value: "running", label: "Em assinatura" },
  { value: "canceled", label: "Cancelados" },
  { value: "", label: "Todos" },
];

/**
 * Vínculo retroativo: envelopes que já existem no Clicksign (assinados fora do
 * sistema) amarrados a um PDF nosso. Read-through — nada do provedor é
 * espelhado além do elo (`externalId`) e dos signatários.
 */
export default async function LinkEnvelopesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; pagina?: string }>;
}) {
  const { status, pagina } = await searchParams;
  const page = Math.max(1, Number(pagina ?? 1) || 1);
  const filter = status ?? "closed";

  let items: {
    externalId: string;
    name: string;
    status: string;
    createdAt: Date | null;
  }[] = [];
  let hasMore = false;
  let error: string | null = null;

  try {
    const result = await container.signatureRequests.listUnlinkedEnvelopes({
      status: filter || undefined,
      page,
      pageSize: 20,
    });
    items = result.items;
    hasMore = result.hasMore;
  } catch (e) {
    // Sem credencial ou provedor fora: a tela explica em vez de estourar.
    error =
      e instanceof Error
        ? e.message
        : "Não foi possível consultar o Clicksign.";
  }

  // Documentos de cada envelope: é por eles que o vínculo é feito (um envelope
  // pode ter N, e cada um vira um pedido aqui).
  const docsByEnvelope = new Map<string, RemoteDocument[]>();
  await Promise.all(
    items.map(async (envelope) => {
      try {
        docsByEnvelope.set(
          envelope.externalId,
          await container.signatureRequests.listEnvelopeDocuments(
            envelope.externalId,
          ),
        );
      } catch {
        // Falha num envelope não derruba a lista inteira.
        docsByEnvelope.set(envelope.externalId, []);
      }
    }),
  );

  // PDFs livres (sem pedido em andamento) — são os candidatos ao vínculo.
  const docs = await container.documents.listAll();
  const pdfs = docs.filter(
    (d) =>
      d.contentType === "application/pdf" ||
      d.filename.toLowerCase().endsWith(".pdf"),
  );
  const existing = await container.signatureRequests.byDocumentIds(
    pdfs.map((d) => d.id),
  );
  const occupied = new Set(
    existing.filter((r) => isLiveSignatureStatus(r.status)).map((r) => r.documentId),
  );
  const linkable: LinkableDocument[] = pdfs
    .filter((d) => !occupied.has(d.id))
    .map((d) => ({
      id: d.id,
      label: d.filename,
      hint: DOCUMENT_OWNER_LABELS[d.ownerType] ?? d.ownerType,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Assinaturas", href: "/gestao/assinaturas" },
          { label: "Vincular envelope" },
        ]}
      />

      <div className="space-y-1">
        <h1 className="text-2xl font-bold">Vincular envelope existente</h1>
        <p className="text-sm text-muted-foreground">
          Envelopes que já estão no Clicksign e ainda não têm pedido aqui. Útil
          para contratos assinados antes do sistema — vincular traz o status e os
          signatários, sem reenviar nada.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((option) => (
          <Button
            key={option.value || "all"}
            asChild
            size="sm"
            variant={filter === option.value ? "default" : "outline"}
          >
            <Link
              href={`/gestao/assinaturas/vincular${option.value ? `?status=${option.value}` : ""}`}
            >
              {option.label}
            </Link>
          </Button>
        ))}
      </div>

      {error ? (
        <Card className="p-6 text-sm">
          <p className="font-medium text-destructive">
            Não foi possível listar os envelopes.
          </p>
          <p className="mt-1 text-muted-foreground">{error}</p>
          <p className="mt-2 text-muted-foreground">
            Verifique as credenciais em{" "}
            <Link href="/gestao/empresa" className="underline">
              Empresa → Integrações
            </Link>
            .
          </p>
        </Card>
      ) : items.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          Nenhum envelope sem vínculo nesta página.
        </Card>
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {items.map((envelope) => (
            <div
              key={envelope.externalId}
              className="flex items-center gap-3 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{envelope.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {envelope.status}
                  {(() => {
                    const n = docsByEnvelope.get(envelope.externalId)?.length ?? 0;
                    return ` · ${n} ${n === 1 ? "documento" : "documentos"}`;
                  })()}
                  {envelope.createdAt
                    ? ` · criado em ${formatDate(envelope.createdAt)}`
                    : ""}
                </p>
              </div>
              <LinkEnvelopeDialog
                externalId={envelope.externalId}
                envelopeName={envelope.name}
                envelopeStatus={envelope.status}
                remoteDocuments={docsByEnvelope.get(envelope.externalId) ?? []}
                documents={linkable}
              />
            </div>
          ))}
        </Card>
      )}

      {!error && (page > 1 || hasMore) ? (
        <div className="flex justify-between">
          <Button asChild variant="outline" size="sm" disabled={page === 1}>
            <Link
              href={`/gestao/assinaturas/vincular?status=${filter}&pagina=${page - 1}`}
            >
              Anterior
            </Link>
          </Button>
          {hasMore ? (
            <Button asChild variant="outline" size="sm">
              <Link
                href={`/gestao/assinaturas/vincular?status=${filter}&pagina=${page + 1}`}
              >
                Próxima
              </Link>
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
