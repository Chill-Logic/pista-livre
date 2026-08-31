import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";
import { LeadStatusSelect } from "@/components/organisms/lead-status-select";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { container } from "@/infra/container";
import { formatDateTime } from "@/lib/format";
import { leadStatusLabel } from "@/lib/labels";
import {
  LEAD_STATUSES,
  isTerminalLeadStatus,
  lostReasonLabel,
} from "@/core/crm/lead.entity";
import {
  moveLeadStatusAction,
  markLeadLostAction,
  deleteTestLeadsAction,
} from "./actions";

export default async function CrmPage() {
  const [leads, funnel] = await Promise.all([
    container.crm.listLeads(),
    container.crm.funnel(),
  ]);
  const testLeadCount = leads.filter((l) => l.isTest).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">CRM — Leads</h1>
          <p className="text-sm text-muted-foreground">
            Captação e funil comercial. O lead anda conforme a efetivação do
            contrato.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {testLeadCount > 0 ? (
            <ConfirmActionButton
              action={deleteTestLeadsAction}
              hidden={{}}
              title={`Apagar ${testLeadCount} lead${testLeadCount === 1 ? "" : "s"} de teste?`}
              description="Remove todos os leads de sandbox (isTest) e suas atividades. Não afeta leads reais nem as métricas. Não pode ser desfeito."
              confirmLabel="Apagar leads de teste"
              triggerLabel={`Apagar leads de teste (${testLeadCount})`}
            />
          ) : null}
          <Button asChild variant="outline">
            <Link href="/gestao/crm/links">Links de campanha</Link>
          </Button>
          <Button asChild>
            <Link href="/gestao/crm/novo">+ Novo lead</Link>
          </Button>
        </div>
      </div>

      {/* Funil por estágio */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {LEAD_STATUSES.map((s) => (
          <Card key={s}>
            <CardContent className="p-3">
              <p className="text-xs text-muted-foreground">{leadStatusLabel(s)}</p>
              <p className="text-2xl font-bold">{funnel.byStatus[s] ?? 0}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Conversão por origem (first-touch) */}
      {funnel.bySource.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Conversão por origem</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Origem</TableHead>
                    <TableHead>Leads</TableHead>
                    <TableHead>Efetivados</TableHead>
                    <TableHead>Conversão</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {funnel.bySource.map((s) => (
                    <TableRow key={s.source}>
                      <TableCell className="font-medium">{s.source}</TableCell>
                      <TableCell>{s.total}</TableCell>
                      <TableCell>{s.won}</TableCell>
                      <TableCell>
                        {s.total > 0
                          ? `${Math.round((s.won / s.total) * 100)}%`
                          : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Perdas por motivo (relatório) */}
      {funnel.lostReasons.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Perdas por motivo</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-wrap gap-2">
              {funnel.lostReasons.map((r) => (
                <li
                  key={r.code}
                  className="rounded-full border px-3 py-1 text-sm"
                >
                  {lostReasonLabel(r.code)}{" "}
                  <span className="font-semibold">{r.count}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {/* Lista de leads */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Leads ({leads.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {leads.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum lead ainda. Compartilhe um{" "}
              <Link href="/gestao/crm/links" className="text-primary underline">
                link de campanha
              </Link>{" "}
              pra começar a captar.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Contato</TableHead>
                    <TableHead>Interesse</TableHead>
                    <TableHead>Origem</TableHead>
                    <TableHead>Quando</TableHead>
                    <TableHead>Estágio</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leads.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell>
                        <p className="flex items-center gap-2 font-medium">
                          <Link
                            href={`/gestao/crm/${l.id}`}
                            className="hover:text-primary hover:underline"
                          >
                            {l.name}
                          </Link>
                          {l.isTest ? (
                            <Badge variant="warning">Teste</Badge>
                          ) : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {l.phone}
                          {l.email ? ` · ${l.email}` : ""}
                        </p>
                      </TableCell>
                      <TableCell className="text-sm">
                        {l.desiredModelName ?? l.desiredVehicle ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {l.first.utmSource ?? "direto"}
                        {l.first.utmCampaign ? ` · ${l.first.utmCampaign}` : ""}
                        {l.campaignLabel ? (
                          <span className="block">{l.campaignLabel}</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(l.createdAt)}
                      </TableCell>
                      <TableCell>
                        {isTerminalLeadStatus(l.status) ? (
                          <Badge
                            variant={
                              l.status === "WON" ? "success" : "destructive"
                            }
                          >
                            {leadStatusLabel(l.status)}
                          </Badge>
                        ) : (
                          <LeadStatusSelect
                            leadId={l.id}
                            status={l.status}
                            action={moveLeadStatusAction}
                            lostAction={markLeadLostAction}
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
