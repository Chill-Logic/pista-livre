import Link from "next/link";
import { FileText, ClipboardCheck } from "lucide-react";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Badge } from "@/components/atoms/badge";
import { RentalStatusBadge } from "@/components/molecules/rental-status-badge";
import { ReimbursementStatusBadge } from "@/components/molecules/reimbursement-status-badge";
import { ReimbursementsLiveRefresh } from "@/components/molecules/reimbursements-live-refresh";
import { InvoicesLiveRefresh } from "@/components/molecules/invoices-live-refresh";
import { ChargesLiveRefresh } from "@/components/molecules/charges-live-refresh";
import { ChargeCard } from "@/components/molecules/charge-card";
import type {
  AsaasChargeRef,
  AsaasInvoiceRef,
} from "@/core/ports/payment-read.port";
import {
  asaasChargeRow,
  manualChargeRow,
  sortChargeRows,
} from "@/lib/charge-view";
import { isManualPayment } from "@/core/payments/payment.entity";
import { ChargeAttachments } from "@/components/molecules/charge-attachments";
import { RequestReimbursementDialog } from "@/components/organisms/request-reimbursement-dialog";
import { CustomerMaintenanceForm } from "@/components/organisms/customer-maintenance-form";
import { CustomerMaintenanceAttachButton } from "@/components/organisms/customer-maintenance-attach-button";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { container } from "@/infra/container";
import type { Document } from "@/core/documents/document.entity";
import type { Rental } from "@/core/rentals/rental.entity";
import {
  isRentalClosed,
  rentalFinancialVisible,
  rentalOperationalVisible,
} from "@/core/rentals/rental.entity";
import {
  formatCurrency,
  formatCalendarDate,
  formatDateTime,
} from "@/lib/format";
import {
  cautionTypeLabel,
  inspectionTypeLabel,
  paymentMethodLabel,
  ratePeriodLabel,
  ratePeriodSuffix,
  billingDayLabel,
} from "@/lib/labels";
import { deleteCustomerInspectionAction } from "@/app/area-cliente/actions";

function isContractCategory(slug: string | undefined): boolean {
  return slug === "contrato" || (slug?.startsWith("contrato-") ?? false);
}

/**
 * Conteúdo da locação no olhar do LOCATÁRIO. Usado no portal do cliente
 * (`interactive`, com botões de ação) e na pré-visualização da gestão
 * ("ver como cliente", `interactive={false}` → tudo somente leitura). `customerId`
 * é a identidade que decide o que é "seu" (vistoria/manutenção/doc do cliente):
 * no portal é o próprio cliente; no preview é `rental.customer.id`, para o staff
 * ver exatamente o que aquele cliente veria.
 */
export async function CustomerRentalContent({
  rental,
  customerId,
  interactive,
}: {
  rental: Rental;
  customerId: string;
  interactive: boolean;
}) {
  const id = rental.id;
  const closed = isRentalClosed(rental.status);
  // Divulgação progressiva por status (ver rental.entity):
  // - financeiro (cobranças/NF) a partir de "Aguardando caução";
  // - operacional (vistorias/manutenções/reembolsos/documentos) a partir de "Ativa".
  const financialVisible = rentalFinancialVisible(rental.status);
  const operationalVisible = rentalOperationalVisible(rental.status);

  const [
    rentalDocs,
    personalDocs,
    contracts,
    inspections,
    vehicleDocs,
    reimbursements,
    maintenances,
    maintenanceCategories,
    walletMethods,
    latestRentDue,
  ] = await Promise.all([
    container.documents.listByOwner("RENTAL", id),
    container.documents.listByOwner("CUSTOMER", customerId),
    container.contracts.listByRental(id),
    container.inspections.listByRental(id),
    container.documents.listByOwner("VEHICLE", rental.vehicle.id),
    container.reimbursements.listByRental(id),
    container.maintenances.listByRental(id),
    container.documentCategories.listForOwner("MAINTENANCE"),
    container.wallet.listByCustomer(customerId),
    container.billing.latestRentDueDate(id),
  ]);

  // Comprovantes anexados ao próprio pedido de reembolso (opcionais).
  const reimbursementDocs = await Promise.all(
    reimbursements.map((r) =>
      container.documents.listByOwner("REIMBURSEMENT", r.id),
    ),
  );
  const docsByReimbursement = new Map<string, Document[]>(
    reimbursements.map((r, idx) => [r.id, reimbursementDocs[idx]]),
  );

  // Receipts per maintenance (to view what the customer attached).
  const maintenanceDocs = await Promise.all(
    maintenances.map((m) => container.documents.listByOwner("MAINTENANCE", m.id)),
  );
  const docsByMaintenance = new Map<string, Document[]>(
    maintenances.map((m, idx) => [m.id, maintenanceDocs[idx]]),
  );
  // Maintenances with a live (non-rejected) reimbursement → hide the retry
  // button. Also keep the LATEST one (any status) to show a rejection reason.
  const reimbByMaintenance = new Map(
    reimbursements
      .filter((r) => r.maintenanceId && r.status !== "REJECTED")
      .map((r) => [r.maintenanceId as string, r]),
  );
  const latestReimbByMaintenance = new Map<string, (typeof reimbursements)[number]>();
  for (const r of reimbursements) {
    if (r.maintenanceId && !latestReimbByMaintenance.has(r.maintenanceId)) {
      latestReimbByMaintenance.set(r.maintenanceId, r); // newest-first list
    }
  }

  // Cobranças + NFs desta locação (read-through). Best-effort: se o Asaas cair,
  // as seções somem.
  // - Cobranças: SEMPRE visíveis (independe do status) — se existe cobrança na
  //   locação, o cliente pode ver/pagar mesmo antes da caução.
  // - NFs: só AUTORIZADAS e só a partir de "Aguardando caução" (financialVisible).
  let charges: AsaasChargeRef[] = [];
  let invoices: AsaasInvoiceRef[] = [];
  try {
    const [allCharges, allInvoices] = await Promise.all([
      container.billing.listAsaasChargesForCustomer(customerId),
      financialVisible
        ? container.billing.listInvoicesForCustomer(customerId)
        : Promise.resolve([] as AsaasInvoiceRef[]),
    ]);
    charges = allCharges.filter((c) => c.externalReference === id);
    invoices = allInvoices.filter(
      (i) => i.status === "AUTHORIZED" && i.externalReference === id,
    );
  } catch {
    // segue sem as seções financeiras
  }
  // NOSSAS cobranças do cliente: as manuais (pix direto para a locadora) viram
  // linha própria e aparecem mesmo com o Asaas fora do ar; as do gateway dão o
  // id por trás do read-through, que é o que permite mostrar os anexos.
  const localCharges = await container.billing.listChargesForCustomer(customerId);
  const localByExternalId = new Map(
    localCharges.flatMap((c) => (c.externalId ? [[c.externalId, c] as const] : [])),
  );
  const paymentDocs = await container.documents.listByOwnerIds(
    "PAYMENT",
    localCharges.map((c) => c.id),
  );
  const docsByPayment = new Map<string, typeof paymentDocs>();
  for (const doc of paymentDocs) {
    const list = docsByPayment.get(doc.ownerId) ?? [];
    list.push(doc);
    docsByPayment.set(doc.ownerId, list);
  }

  const chargeRows = sortChargeRows([
    ...charges.map((c) => asaasChargeRow(c, null, localByExternalId.get(c.id))),
    ...localCharges
      .filter((c) => isManualPayment(c) && c.rentalId === id)
      .map((c) => manualChargeRow(c)),
  ]);
  // CRLV do veículo — visível ao locatário só com a locação ATIVA (readonly).
  const crlvDocs = vehicleDocs.filter((d) => d.category?.slug === "crlv");

  // Photos per inspection (to view what the customer/lessor captured).
  const inspectionPhotos = await Promise.all(
    inspections.map((i) => container.documents.listByOwner("INSPECTION", i.id)),
  );
  const photosByInspection = new Map<string, Document[]>(
    inspections.map((i, idx) => [i.id, inspectionPhotos[idx]]),
  );

  const contractPdfIds = new Set(
    contracts.map((c) => c.documentId).filter((v): v is string => Boolean(v)),
  );
  const contractDocs = rentalDocs.filter(
    (d) => contractPdfIds.has(d.id) || isContractCategory(d.category?.slug),
  );
  const otherRentalDocs = rentalDocs.filter(
    (d) => !contractPdfIds.has(d.id) && !isContractCategory(d.category?.slug),
  );

  const info: [string, React.ReactNode][] = [
    [
      "Veículo",
      `${rental.vehicle.brand} ${rental.vehicle.model} · ${rental.vehicle.plate}`,
    ],
    ["Início", formatCalendarDate(rental.startDate)],
    ["Fim", rental.endDate ? formatCalendarDate(rental.endDate) : "Em aberto"],
    [
      "Valor",
      `${formatCurrency(rental.rate)} · ${ratePeriodLabel(rental.ratePeriod)} (/${ratePeriodSuffix(rental.ratePeriod)})`,
    ],
    [
      "Forma de pagamento",
      rental.paymentMethod ? paymentMethodLabel(rental.paymentMethod) : "—",
    ],
    [
      "Dia de cobrança",
      billingDayLabel({
        ratePeriod: rental.ratePeriod,
        paymentWeekday: rental.paymentWeekday,
        anchor: latestRentDue,
      }),
    ],
    [
      "Caução",
      rental.cautionType
        ? `${cautionTypeLabel(rental.cautionType)}${rental.cautionTotal != null ? ` · ${formatCurrency(rental.cautionTotal)}` : ""}`
        : "—",
    ],
  ];

  return (
    <div className="space-y-6">
      <ReimbursementsLiveRefresh rentalId={id} />
      <InvoicesLiveRefresh rentalId={id} />
      {interactive ? (
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href="/area-cliente">← Minhas locações</Link>
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-mono text-xl font-bold">{rental.code}</h1>
        <RentalStatusBadge status={rental.status} />
      </div>

      {closed ? (
        <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
          Locação encerrada — somente leitura.
        </p>
      ) : !financialVisible ? (
        <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
          Locação em preparação. Assim que a caução for liberada, suas notas
          fiscais aparecem aqui.
        </p>
      ) : !operationalVisible ? (
        <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
          {rental.status === "AWAITING_DELIVERY"
            ? "Caução confirmada — aguardando a entrega do veículo. Vistorias, manutenções e reembolsos ficam disponíveis quando a locação for ativada."
            : "Aguardando o pagamento da caução. Vistorias, manutenções e reembolsos ficam disponíveis quando a locação for ativada."}
        </p>
      ) : null}

      {/* Detalhes */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Detalhes</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {info.map(([label, value], i) => (
              <div key={i}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      {/* Contrato */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Contrato</CardTitle>
        </CardHeader>
        <CardContent>
          {contractDocs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum contrato disponível.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {contractDocs.map((doc) => (
                <li key={doc.id} className="flex items-center gap-3 p-3">
                  <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{doc.filename}</p>
                    <p className="text-xs text-muted-foreground">
                      {doc.category?.name ?? "Contrato"}
                    </p>
                  </div>
                  <FileViewDownload url={doc.url} filename={doc.filename} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* CRLV do veículo — só com a locação ATIVA (o cliente está com o veículo) */}
      {rental.status === "ACTIVE" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">CRLV do veículo</CardTitle>
          </CardHeader>
          <CardContent>
            {crlvDocs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                CRLV ainda não disponível.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border">
                {crlvDocs.map((doc) => (
                  <li key={doc.id} className="flex items-center gap-3 p-3">
                    <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {doc.filename}
                      </p>
                      <p className="text-xs text-muted-foreground">CRLV</p>
                    </div>
                    <FileViewDownload url={doc.url} filename={doc.filename} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Cobranças desta locação — sempre visíveis (independe do status) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cobranças</CardTitle>
        </CardHeader>
        <CardContent>
          <ChargesLiveRefresh rentalId={id} />
          {chargeRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma cobrança nesta locação ainda.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {chargeRows.map((row) => (
                <ChargeCard
                  key={row.key}
                  title={row.title}
                  methodLabel={row.methodLabel}
                  dueDate={row.dueDate}
                  status={row.status}
                  amounts={row.amounts}
                  paidAtLabel={row.paidAtLabel}
                  meta={row.meta}
                  invoiceUrl={row.invoiceUrl}
                  pix={row.pix}
                  attachments={
                    row.payment ? (
                      <ChargeAttachments
                        paymentId={row.payment.id}
                        documents={docsByPayment.get(row.payment.id) ?? []}
                        readOnly
                      />
                    ) : null
                  }
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Notas fiscais (só autorizadas desta locação) */}
      {invoices.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Notas fiscais</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border rounded-lg border">
              {invoices.map((inv) => (
                <li key={inv.id} className="flex flex-wrap items-center gap-3 p-3">
                  <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {formatCurrency(inv.value)}
                      {inv.number ? ` · NF ${inv.number}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {inv.effectiveDate
                        ? formatCalendarDate(new Date(inv.effectiveDate))
                        : "—"}
                    </p>
                  </div>
                  {inv.pdfUrl ? (
                    <Button asChild variant="outline" size="sm">
                      <a
                        href={inv.pdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        PDF
                      </a>
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {/* Operacional (vistorias/manutenções/reembolsos/docs): a partir de "Ativa" */}
      {operationalVisible ? (
        <>
          {/* Vistorias */}
          <Card>
            <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base">Vistorias</CardTitle>
              {interactive && !closed ? (
                <Button asChild size="sm">
                  <Link href={`/area-cliente/locacoes/${id}/vistorias/nova`}>
                    <ClipboardCheck className="mr-1 h-4 w-4" /> Realizar vistoria
                  </Link>
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {inspections.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma vistoria nesta locação ainda.
                </p>
              ) : (
                <ul className="space-y-3">
                  {inspections.map((insp) => {
                    const mine = insp.performedByCustomerId === customerId;
                    const photos = photosByInspection.get(insp.id) ?? [];
                    return (
                      <li key={insp.id} className="rounded-lg border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium">
                            {formatDateTime(insp.createdAt)}
                          </span>
                          <Badge variant={mine ? "success" : "neutral"}>
                            {mine ? "Feita por você" : "Feita pela locadora"}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {inspectionTypeLabel(insp.type)}
                          {insp.mileage != null
                            ? ` · ${insp.mileage.toLocaleString("pt-BR")} km`
                            : ""}
                          {` · ${photos.length} foto${photos.length === 1 ? "" : "s"}`}
                        </p>
                        {photos.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {photos.map((p) => (
                              <FileViewDownload
                                key={p.id}
                                url={p.url}
                                filename={p.filename}
                              />
                            ))}
                          </div>
                        ) : null}
                        {interactive && mine && !closed ? (
                          <div className="mt-2 flex justify-end">
                            <ConfirmActionButton
                              action={deleteCustomerInspectionAction}
                              hidden={{ inspectionId: insp.id, rentalId: id }}
                              title="Excluir vistoria?"
                              description="Remove a vistoria e suas fotos. Não pode ser desfeito."
                            />
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Manutenções (registradas pelo cliente → pedir reembolso) */}
          <Card>
            <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base">Manutenções</CardTitle>
              {interactive && !closed ? (
                <CustomerMaintenanceForm rentalId={id} />
              ) : null}
            </CardHeader>
            <CardContent>
              {maintenances.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma manutenção registrada. Pagou um serviço no veículo?
                  Registre aqui e peça o reembolso.
                </p>
              ) : (
                <ul className="space-y-3">
                  {maintenances.map((m) => {
                    const mine = m.performedByCustomerId === customerId;
                    const receipts = docsByMaintenance.get(m.id) ?? [];
                    const reimb = reimbByMaintenance.get(m.id);
                    const latest = latestReimbByMaintenance.get(m.id);
                    const wasRejected = latest?.status === "REJECTED";
                    const canRequest =
                      interactive && mine && !closed && !!m.cost && m.cost > 0;
                    return (
                      <li key={m.id} className="rounded-lg border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium">
                            {formatCalendarDate(m.performedAt)}
                            {m.cost != null ? ` · ${formatCurrency(m.cost)}` : ""}
                          </span>
                          <Badge variant={mine ? "success" : "neutral"}>
                            {mine
                              ? "Registrada por você"
                              : "Registrada pela locadora"}
                          </Badge>
                        </div>
                        {m.description ? (
                          <p className="mt-1 text-sm text-muted-foreground">
                            {m.description}
                          </p>
                        ) : null}
                        {receipts.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {receipts.map((d) => (
                              <FileViewDownload
                                key={d.id}
                                url={d.url}
                                filename={d.filename}
                              />
                            ))}
                          </div>
                        ) : null}
                        {wasRejected ? (
                          <p className="mt-2 text-xs text-destructive">
                            Reembolso recusado
                            {latest?.staffNote ? ` — ${latest.staffNote}` : ""}.
                            Ajuste e peça de novo.
                          </p>
                        ) : null}
                        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                          {interactive && mine && !closed ? (
                            <CustomerMaintenanceAttachButton
                              rentalId={id}
                              maintenanceId={m.id}
                              categories={maintenanceCategories}
                            />
                          ) : null}
                          {reimb ? (
                            <span className="flex items-center gap-2 text-xs text-muted-foreground">
                              Reembolso:
                              <ReimbursementStatusBadge status={reimb.status} />
                            </span>
                          ) : canRequest ? (
                            <RequestReimbursementDialog
                              rentalId={id}
                              walletMethods={walletMethods}
                              maintenanceId={m.id}
                              fixedAmount={m.cost!}
                              defaultReason={`Reembolso da manutenção: ${m.description ?? ""}`.trim()}
                              triggerLabel={
                                wasRejected ? "Pedir de novo" : "Pedir reembolso"
                              }
                            />
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Reembolsos */}
          <Card>
            <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base">Reembolsos</CardTitle>
              {interactive && !closed ? (
                <RequestReimbursementDialog
                  rentalId={id}
                  walletMethods={walletMethods}
                />
              ) : null}
            </CardHeader>
            <CardContent>
              {reimbursements.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma solicitação de reembolso.
                </p>
              ) : (
                <ul className="divide-y divide-border rounded-lg border">
                  {reimbursements.map((r) => (
                    <li key={r.id} className="p-3">
                      <div className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">
                            {formatCurrency(r.amount)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDateTime(r.createdAt)}
                          </p>
                        </div>
                        <ReimbursementStatusBadge status={r.status} />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {r.reason}
                      </p>
                      {(docsByReimbursement.get(r.id) ?? []).length > 0 ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="text-xs text-muted-foreground">
                            Anexos:
                          </span>
                          {(docsByReimbursement.get(r.id) ?? []).map((doc) => (
                            <FileViewDownload
                              key={doc.id}
                              url={doc.url}
                              filename={doc.filename}
                            />
                          ))}
                        </div>
                      ) : null}
                      {r.status === "REJECTED" && r.staffNote ? (
                        <p className="mt-1 text-xs text-destructive">
                          Recusado: {r.staffNote}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Documentos da locação — somente leitura (o cliente anexa recibo na
              manutenção e fotos na vistoria, não avulso aqui). */}
          {otherRentalDocs.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Documentos da locação</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y divide-border rounded-lg border">
                  {otherRentalDocs.map((doc) => (
                    <li key={doc.id} className="flex items-center gap-3 p-3">
                      <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {doc.filename}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {doc.category?.name ?? "Documento"}
                        </p>
                      </div>
                      <FileViewDownload url={doc.url} filename={doc.filename} />
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}

      {/* Meus documentos (pessoais) */}
      {personalDocs.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Meus documentos</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border rounded-lg border">
              {personalDocs.map((doc) => (
                <li key={doc.id} className="flex items-center gap-3 p-3">
                  <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{doc.filename}</p>
                    <p className="text-xs text-muted-foreground">
                      {doc.category?.name ?? "Documento"}
                    </p>
                  </div>
                  <FileViewDownload url={doc.url} filename={doc.filename} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
