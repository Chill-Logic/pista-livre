import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Badge } from "@/components/atoms/badge";
import { Button } from "@/components/atoms/button";
import { LeadStatusSelect } from "@/components/organisms/lead-status-select";
import { LeadActivityForm } from "@/components/organisms/lead-activity-form";
import { LeadNotesForm } from "@/components/organisms/lead-notes-form";
import { LeadReasonDialog } from "@/components/organisms/lead-reason-dialog";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { RenameDocumentButton } from "@/components/molecules/rename-document-button";
import { CopyProposalButton } from "@/components/molecules/copy-proposal-button";
import { CopyField } from "@/components/molecules/copy-field";
import { QuestionnaireLinkButton } from "@/components/molecules/questionnaire-link-button";
import { container } from "@/infra/container";
import { env } from "@/infra/config/env";
import { COMPANY } from "@/infra/config/company";
import { NotFoundError } from "@/core/shared/errors";
import { formatDateTime } from "@/lib/format";
import {
  leadStatusLabel,
  leadActivityTypeLabel,
  proposalStatusLabel,
} from "@/lib/labels";
import {
  appsExperienceLabel,
  incomeTypeLabel,
  isTerminalLeadStatus,
  lostReasonLabel,
  type Lead,
  type LeadTouch,
} from "@/core/crm/lead.entity";
import { isSessionExpired } from "@/core/questionnaire/questionnaire.entity";
import { planPriceLabel } from "@/lib/plan-view";
import {
  moveLeadStatusAction,
  addLeadActivityAction,
  updateLeadNotesAction,
  reopenLeadAction,
  markLeadLostAction,
  deleteLeadAction,
} from "../actions";
import {
  acceptProposalAction,
  rejectProposalAction,
  deleteProposalAction,
} from "../proposals-actions";

function TouchInfo({ label, t }: { label: string; t: LeadTouch }) {
  const has = t.utmSource || t.utmCampaign || t.referrer || t.landing;
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      {has ? (
        <ul className="mt-1 space-y-0.5 text-xs">
          <li>origem: {t.utmSource ?? "—"} · {t.utmMedium ?? "—"}</li>
          <li>campanha: {t.utmCampaign ?? "—"}</li>
          {t.utmContent ? <li>conteúdo: {t.utmContent}</li> : null}
          {t.referrer ? <li className="truncate">ref: {t.referrer}</li> : null}
          {t.landing ? <li className="truncate">landing: {t.landing}</li> : null}
          {t.touchAt ? <li>em: {formatDateTime(t.touchAt)}</li> : null}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">Sem dados (direto).</p>
      )}
    </div>
  );
}

export default async function LeadDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let lead: Lead;
  try {
    lead = await container.crm.getLead(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const activities = await container.crm.listActivities(id);
  const activityDocs = await Promise.all(
    activities.map((a) =>
      container.documents.listByOwner("LEAD_ACTIVITY", a.id),
    ),
  );
  const attachmentsByActivity = new Map(
    activities.map((a, i) => [a.id, activityDocs[i]]),
  );
  const proposals = await container.proposals.listByLead(id);
  const questionnaire = await container.questionnaire.latestForLead(id);
  const interestedPlan = await container.plans.findById(lead.interestedPlanId);
  const leadDocs = await container.documents.listByOwner("LEAD", id);
  // Proposta convertida nasceu avulsa: o PDF dela pertence à própria proposta,
  // não ao lead — então resolve por id, senão a linha ficaria sem o arquivo.
  const proposalDocs = await container.documents.byIds(
    proposals
      .map((p) => p.documentId)
      .filter((docId): docId is string => !!docId),
  );
  const docById = new Map([...leadDocs, ...proposalDocs].map((d) => [d.id, d]));

  // Criar cadastro = ir pro cadastro de cliente com nome/telefone/e-mail
  // pré-preenchidos. NÃO fecha o funil: o cadastro existe porque o contrato
  // precisa dele; o ganho (WON) é a assinatura do contrato.
  const convertHref =
    "/gestao/clientes/novo?" +
    new URLSearchParams({
      leadId: lead.id,
      name: lead.name,
      phone: lead.phone,
      ...(lead.email ? { email: lead.email } : {}),
    }).toString();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href="/gestao/crm">← CRM</Link>
          </Button>
          <h1 className="text-2xl font-bold">{lead.name}</h1>
          {lead.isTest ? <Badge variant="warning">Teste</Badge> : null}
        </div>
        <div className="flex items-center gap-2">
          {lead.customerId ? (
            <Button asChild variant="outline">
              <Link href={`/gestao/clientes/${lead.customerId}`}>
                Ver cadastro
              </Link>
            </Button>
          ) : lead.status !== "LOST" ? (
            <Button asChild>
              <Link href={convertHref}>Criar cadastro do cliente</Link>
            </Button>
          ) : null}
          <ConfirmActionButton
            action={deleteLeadAction}
            hidden={{ leadId: lead.id }}
            title="Excluir lead?"
            description="Remove o lead e sua trilha de atividades. Não pode ser desfeito."
            triggerLabel="Excluir"
          />
        </div>
      </div>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Questionário</CardTitle>
          {questionnaire &&
          !questionnaire.submittedAt &&
          !isSessionExpired(questionnaire) ? null : (
            <QuestionnaireLinkButton leadId={lead.id} />
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {questionnaire &&
          !questionnaire.submittedAt &&
          !isSessionExpired(questionnaire) ? (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">
                Link para enviar ao cliente (válido até{" "}
                {formatDateTime(questionnaire.expiresAt)}):
              </p>
              <CopyField
                value={`${env.APP_URL}/questionario/${questionnaire.token}`}
              />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {questionnaire?.submittedAt
                ? `Cadastro enviado pelo cliente em ${formatDateTime(questionnaire.submittedAt)}.`
                : "Gere um link para o cliente responder a qualificação, ver os planos e mandar o cadastro."}
            </p>
          )}

          {lead.qualifiedAt ? (
            <ul className="space-y-1 text-sm">
              <li>
                <span className="text-muted-foreground">Apps:</span>{" "}
                {lead.workApps.length ? lead.workApps.join(", ") : "—"}
              </li>
              <li>
                <span className="text-muted-foreground">Tempo de app:</span>{" "}
                {appsExperienceLabel(lead.appsExperience) ?? "—"}
              </li>
              <li>
                <span className="text-muted-foreground">Renda:</span>{" "}
                {incomeTypeLabel(lead.incomeType) ?? "—"}
              </li>
              <li>
                <span className="text-muted-foreground">Quer moto própria:</span>{" "}
                {lead.wantsOwnVehicle === null
                  ? "—"
                  : lead.wantsOwnVehicle
                    ? "Sim"
                    : "Não"}
              </li>
              {interestedPlan ? (
                <li>
                  <span className="text-muted-foreground">
                    Plano escolhido:
                  </span>{" "}
                  {interestedPlan.name} ({planPriceLabel(interestedPlan)})
                </li>
              ) : null}
              <li className="text-xs text-muted-foreground">
                Respondido em {formatDateTime(lead.qualifiedAt)}
              </li>
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Propostas de locação</CardTitle>
          <Button asChild size="sm">
            <Link href={`/gestao/crm/${lead.id}/proposta/nova`}>
              Emitir proposta
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {proposals.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma proposta emitida ainda. Emita uma minuta enxuta para
              apresentar ao lead antes do contrato.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {proposals.map((p) => {
                const doc = p.documentId ? docById.get(p.documentId) : null;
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
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Badge variant={variant}>
                          {proposalStatusLabel(p.status)}
                        </Badge>
                        <span className="text-sm text-muted-foreground">
                          {formatDateTime(p.createdAt)}
                        </span>
                      </div>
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
                      {p.status === "SENT" ? (
                        <>
                          <ConfirmActionButton
                            action={acceptProposalAction}
                            hidden={{ proposalId: p.id, leadId: lead.id }}
                            title="Marcar proposta como aceita?"
                            description="Registra que o lead aceitou esta proposta. Depois é só converter em cliente."
                            confirmLabel="Marcar aceita"
                            triggerLabel="Aceita"
                          />
                          <LeadReasonDialog
                            triggerLabel="Recusar"
                            title="Recusar proposta"
                            description="Registra a recusa. Você pode ajustar e emitir outra proposta."
                            reasonPlaceholder="Por que recusou? (ex.: valor acima do esperado)"
                            action={rejectProposalAction}
                            hidden={{ proposalId: p.id, leadId: lead.id }}
                          />
                        </>
                      ) : null}
                      <ConfirmActionButton
                        action={deleteProposalAction}
                        hidden={{ proposalId: p.id, leadId: lead.id }}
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Contato</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>
                <span className="text-muted-foreground">Telefone:</span>{" "}
                {lead.phone}
              </p>
              {lead.email ? (
                <p>
                  <span className="text-muted-foreground">E-mail:</span>{" "}
                  {lead.email}
                </p>
              ) : null}
              <p>
                <span className="text-muted-foreground">Interesse:</span>{" "}
                {lead.desiredModelName ?? lead.desiredVehicle ?? "—"}
              </p>
              {lead.reopenedFromId ? (
                <p className="text-xs text-muted-foreground">
                  Retomada de{" "}
                  <Link
                    href={`/gestao/crm/${lead.reopenedFromId}`}
                    className="text-primary underline"
                  >
                    {lead.reopenedFromName ?? "lead anterior"}
                  </Link>
                  {lead.reopenReason ? ` — motivo: ${lead.reopenReason}` : ""}
                </p>
              ) : null}

              {isTerminalLeadStatus(lead.status) ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">Estágio:</span>
                    <Badge
                      variant={lead.status === "WON" ? "success" : "destructive"}
                    >
                      {leadStatusLabel(lead.status)}
                    </Badge>
                  </div>
                  {lead.status === "LOST" &&
                  (lead.lostReasons.length > 0 || lead.lostReason) ? (
                    <p className="text-xs text-muted-foreground">
                      Motivo da perda:{" "}
                      {lead.lostReasons.map(lostReasonLabel).join(", ")}
                      {lead.lostReason ? ` · ${lead.lostReason}` : ""}
                    </p>
                  ) : null}
                  <LeadReasonDialog
                    triggerLabel="Retomar lead"
                    title="Retomar lead"
                    description="Cria uma nova tentativa (cópia). O lead atual fica intacto como histórico."
                    reasonPlaceholder="Por que está retomando? (ex.: cliente voltou a responder)"
                    action={reopenLeadAction}
                    hidden={{ leadId: lead.id }}
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">Estágio:</span>
                  <LeadStatusSelect
                    leadId={lead.id}
                    status={lead.status}
                    action={moveLeadStatusAction}
                    lostAction={markLeadLostAction}
                  />
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Observação</CardTitle>
            </CardHeader>
            <CardContent>
              <LeadNotesForm
                leadId={lead.id}
                notes={lead.notes}
                action={updateLeadNotesAction}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Atribuição</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TouchInfo label="Primeiro toque" t={lead.first} />
              <TouchInfo label="Último toque" t={lead.last} />
              {lead.campaignLabel ? (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Link: {lead.campaignLabel}
                </p>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Atividades</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <LeadActivityForm leadId={lead.id} action={addLeadActivityAction} />
            {activities.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma atividade ainda.
              </p>
            ) : (
              <ol className="space-y-3 border-l pl-4">
                {activities.map((a) => {
                  const atts = attachmentsByActivity.get(a.id) ?? [];
                  return (
                    <li key={a.id} className="relative">
                      <span className="absolute -left-[21px] top-1 h-2 w-2 rounded-full bg-primary" />
                      <p className="text-sm font-medium">
                        {leadActivityTypeLabel(a.type)}
                        {a.type === "STATUS_CHANGE" && a.note
                          ? ` → ${leadStatusLabel(a.note)}`
                          : ""}
                      </p>
                      {a.type !== "STATUS_CHANGE" && a.note ? (
                        <p className="text-sm text-muted-foreground">{a.note}</p>
                      ) : null}
                      {atts.length > 0 ? (
                        <ul className="mt-1 space-y-1">
                          {atts.map((d) => (
                            <li key={d.id} className="flex items-center gap-2">
                              <span className="truncate text-xs text-muted-foreground">
                                {d.filename}
                              </span>
                              <FileViewDownload
                                url={d.url}
                                filename={d.filename}
                              />
                              <RenameDocumentButton
                                documentId={d.id}
                                ownerType="LEAD_ACTIVITY"
                                ownerId={a.id}
                                filename={d.filename}
                              />
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(a.createdAt)}
                        {a.createdByName ? ` · ${a.createdByName}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
