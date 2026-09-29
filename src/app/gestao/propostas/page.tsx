import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Badge } from "@/components/atoms/badge";
import { Button } from "@/components/atoms/button";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { CopyProposalButton } from "@/components/molecules/copy-proposal-button";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { RenameDocumentButton } from "@/components/molecules/rename-document-button";
import { ConvertProposalDialog } from "@/components/organisms/convert-proposal-dialog";
import { LeadReasonDialog } from "@/components/organisms/lead-reason-dialog";
import { container } from "@/infra/container";
import { COMPANY } from "@/infra/config/company";
import { formatDateTime } from "@/lib/format";
import { proposalStatusLabel } from "@/lib/labels";
import { proposalRecipientName } from "@/core/proposals/proposal.entity";
import {
  acceptProposalAction,
  deleteProposalAction,
  rejectProposalAction,
} from "@/app/gestao/crm/proposals-actions";

/**
 * Todas as propostas emitidas — as do funil e as AVULSAS (sem lead), que não
 * teriam outra tela onde aparecer.
 */
export default async function ProposalsPage() {
  const proposals = await container.proposals.listRecent();

  const [documents, leads] = await Promise.all([
    container.documents.byIds(
      proposals.map((p) => p.documentId).filter((id): id is string => !!id),
    ),
    container.crm.leadsByIds([
      ...new Set(
        proposals.map((p) => p.leadId).filter((id): id is string => !!id),
      ),
    ]),
  ]);
  const docById = new Map(documents.map((d) => [d.id, d]));
  const leadById = new Map(leads.map((l) => [l.id, l]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Propostas</h1>
          <p className="text-sm text-muted-foreground">
            A minuta enxuta apresentada antes do contrato. Pode sair de um lead
            do CRM ou avulsa, para quem ainda não está no funil.
          </p>
        </div>
        <Button asChild>
          <Link href="/gestao/propostas/nova">+ Nova proposta</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Emitidas ({proposals.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {proposals.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma proposta emitida ainda.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {proposals.map((p) => {
                const doc = p.documentId ? docById.get(p.documentId) : null;
                const lead = p.leadId ? leadById.get(p.leadId) : null;
                const variant =
                  p.status === "ACCEPTED"
                    ? "success"
                    : p.status === "REJECTED"
                      ? "destructive"
                      : "neutral";
                return (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">
                          {proposalRecipientName(p)}
                        </span>
                        <Badge variant={variant}>
                          {proposalStatusLabel(p.status)}
                        </Badge>
                        {lead ? (
                          <Link
                            href={`/gestao/crm/${lead.id}`}
                            className="text-xs text-primary hover:underline"
                          >
                            Lead do CRM
                          </Link>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Avulsa
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(p.createdAt)}
                        {p.recipientPhone ? ` · ${p.recipientPhone}` : ""}
                      </p>
                      {p.status === "REJECTED" && p.rejectionReason ? (
                        <p className="text-xs text-muted-foreground">
                          Motivo: {p.rejectionReason}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {doc ? (
                        <>
                          <FileViewDownload
                            url={doc.url}
                            filename={doc.filename}
                          />
                          <RenameDocumentButton
                            documentId={doc.id}
                            ownerType={doc.ownerType}
                            ownerId={doc.ownerId}
                            filename={doc.filename}
                          />
                        </>
                      ) : null}
                      <CopyProposalButton
                        html={p.renderedHtml}
                        companyLegalName={COMPANY.legalName}
                        size="sm"
                      />
                      {p.leadId ? null : (
                        <ConvertProposalDialog
                          proposalId={p.id}
                          name={proposalRecipientName(p)}
                          phone={p.recipientPhone}
                          email={p.recipientEmail}
                        />
                      )}
                      {p.status === "SENT" ? (
                        <>
                          <ConfirmActionButton
                            action={acceptProposalAction}
                            hidden={{ proposalId: p.id, leadId: p.leadId ?? "" }}
                            title="Marcar proposta como aceita?"
                            description="Registra que o destinatário aceitou esta proposta."
                            confirmLabel="Marcar aceita"
                            triggerLabel="Aceita"
                          />
                          <LeadReasonDialog
                            triggerLabel="Recusar"
                            title="Recusar proposta"
                            description="Registra a recusa. Você pode ajustar e emitir outra proposta."
                            reasonPlaceholder="Por que recusou? (ex.: valor acima do esperado)"
                            action={rejectProposalAction}
                            hidden={{ proposalId: p.id, leadId: p.leadId ?? "" }}
                          />
                        </>
                      ) : null}
                      <ConfirmActionButton
                        action={deleteProposalAction}
                        hidden={{ proposalId: p.id, leadId: p.leadId ?? "" }}
                        title="Excluir proposta?"
                        description="Remove a proposta e o PDF. Não pode ser desfeito."
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
