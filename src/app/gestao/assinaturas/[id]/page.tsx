import { notFound } from "next/navigation";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Card } from "@/components/atoms/card";
import { Breadcrumbs } from "@/components/molecules/breadcrumbs";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { ResendInviteButton } from "@/components/molecules/resend-invite-button";
import { SignaturesLiveRefresh } from "@/components/molecules/signatures-live-refresh";
import {
  SignatureStatusBadge,
  SignerStatusBadge,
} from "@/components/molecules/signature-status-badge";
import { SignatureSignersEditor } from "@/components/organisms/signature-signers-editor";
import { SignatureSendDialog } from "@/components/organisms/signature-send-dialog";
import { SignatureRequestActions } from "@/components/organisms/signature-request-actions";
import { SignatureSettingsForm } from "@/components/organisms/signature-settings-form";
import { container } from "@/infra/container";
import { formatDateTime } from "@/lib/format";
import { signerChannelLabel, signerRoleLabel } from "@/lib/labels";
import { signatureBlockers } from "@/core/signatures/signature-request.entity";
import type { SignerCandidate } from "@/components/organisms/signature-signers-editor";

export default async function SignatureRequestPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const request = await container.signatureRequests.get(id);
  if (!request) notFound();

  const doc = await container.documents.findById(request.documentId);
  const blockers = signatureBlockers(request);
  const isDraft = request.status === "DRAFT";

  // Candidatos a signatário: quem já está na base (clientes e equipe) entra com
  // os dados preenchidos — redigitar CPF é onde nasce erro de qualificação.
  const [customers, users] = await Promise.all([
    container.customers.listAll(),
    container.users.list(),
  ]);
  const candidates: SignerCandidate[] = [
    ...customers.map((c) => ({
      id: c.id,
      kind: "customer" as const,
      label: `${c.name} — cliente`,
      name: c.name,
      email: c.email,
      documentation: c.document,
      phone: c.phone,
    })),
    // O contato de emergência do cliente também pode assinar (testemunha,
    // fiador, responsável). É OUTRA pessoa: entra sem elo com o cadastro.
    ...customers
      .filter((c) => c.emergencyContactName && c.emergencyContactEmail)
      .map((c) => ({
        id: `contact:${c.id}`,
        kind: "contact" as const,
        label: `${c.emergencyContactName} — contato de ${c.name}`,
        name: c.emergencyContactName ?? "",
        email: c.emergencyContactEmail ?? "",
        documentation: null,
        phone: c.emergencyContactPhone,
      })),
    ...users.map((u) => ({
      id: u.id,
      kind: "user" as const,
      label: `${u.name} — equipe`,
      name: u.name,
      email: u.email,
      documentation: u.cpf ?? null,
      phone: null,
    })),
  ];

  return (
    <div className="space-y-6">
      <SignaturesLiveRefresh requestId={request.id} />
      <Breadcrumbs
        items={[
          { label: "Assinaturas", href: "/gestao/assinaturas" },
          { label: request.name },
        ]}
      />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">{request.name}</h1>
          <div className="flex items-center gap-2">
            <SignatureStatusBadge status={request.status} />
            {request.source === "IMPORTED" ? (
              <span className="text-xs text-muted-foreground">
                vinculado de um envelope existente
              </span>
            ) : null}
            {request.sentAt ? (
              <span className="text-xs text-muted-foreground">
                enviado em {formatDateTime(request.sentAt)}
              </span>
            ) : null}
            {request.signedAt ? (
              <span className="text-xs text-muted-foreground">
                assinado em {formatDateTime(request.signedAt)}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SignatureRequestActions request={request} />
          {isDraft ? (
            <SignatureSendDialog request={request} blockers={blockers} />
          ) : null}
        </div>
      </div>

      {doc ? (
        <Card className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{doc.filename}</p>
            <p className="text-xs text-muted-foreground">
              É este arquivo que será assinado.
            </p>
          </div>
          <FileViewDownload url={doc.url} filename={doc.filename} />
        </Card>
      ) : (
        <Card className="p-4 text-sm text-destructive">
          O PDF deste pedido não existe mais.
        </Card>
      )}

      {isDraft && blockers.length > 0 ? (
        <Card className="space-y-2 border-warning p-4">
          <p className="flex items-center gap-2 text-sm font-medium">
            <AlertTriangle className="h-4 w-4" />
            Falta isto para poder solicitar a assinatura
          </p>
          <ul className="list-inside list-disc space-y-1 text-sm text-muted-foreground">
            {blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Configuração</h2>
        <SignatureSettingsForm request={request} readOnly={!isDraft} />
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold">Signatários</h2>
          <p className="text-xs text-muted-foreground">
            A ordem define quem é convidado primeiro. Quem está na mesma posição
            assina em paralelo.
          </p>
        </div>
        {!isDraft && request.signers.length > 0 ? (
          <Card className="divide-y divide-border overflow-hidden">
            {[...request.signers]
              .sort((a, b) => a.order - b.order)
              .map((signer, index) => (
                <div
                  key={signer.id}
                  className="flex items-center gap-3 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {index + 1}. {signer.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {signer.email} · {signerRoleLabel(signer.role)} · convite
                      por {signerChannelLabel(signer.notify)}
                    </p>
                  </div>
                  {signer.status === "PENDING" && signer.externalId ? (
                    <ResendInviteButton
                      requestId={request.id}
                      signerId={signer.id}
                    />
                  ) : null}
                  <SignerStatusBadge status={signer.status} />
                </div>
              ))}
          </Card>
        ) : (
          <SignatureSignersEditor
            requestId={request.id}
            signers={request.signers}
            candidates={candidates}
            readOnly={!isDraft}
          />
        )}
      </section>

      <p className="text-xs text-muted-foreground">
        <Link href="/gestao/assinaturas" className="hover:text-primary">
          ← Voltar para Assinaturas
        </Link>
      </p>
    </div>
  );
}
