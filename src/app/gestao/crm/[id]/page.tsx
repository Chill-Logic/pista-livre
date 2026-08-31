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
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import { formatDateTime } from "@/lib/format";
import { leadStatusLabel, leadActivityTypeLabel } from "@/lib/labels";
import {
  isTerminalLeadStatus,
  lostReasonLabel,
  type Lead,
  type LeadTouch,
} from "@/core/crm/lead.entity";
import {
  moveLeadStatusAction,
  addLeadActivityAction,
  updateLeadNotesAction,
  reopenLeadAction,
  markLeadLostAction,
  deleteLeadAction,
} from "../actions";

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

  // Converter = ir pro cadastro de cliente com nome/telefone/e-mail pré-preenchidos
  // (o vínculo lead→cliente + WON é fechado ao criar o cliente).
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
                Ver cliente
              </Link>
            </Button>
          ) : lead.status !== "LOST" ? (
            <Button asChild>
              <Link href={convertHref}>Converter em cliente</Link>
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
                {activities.map((a) => (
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
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(a.createdAt)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
