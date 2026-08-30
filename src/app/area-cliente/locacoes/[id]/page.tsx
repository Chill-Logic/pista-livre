import Link from "next/link";
import { notFound } from "next/navigation";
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
import { RequestReimbursementDialog } from "@/components/organisms/request-reimbursement-dialog";
import { CustomerMaintenanceForm } from "@/components/organisms/customer-maintenance-form";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { container } from "@/infra/container";
import { requireCustomer } from "@/lib/customer-auth";
import { NotFoundError } from "@/core/shared/errors";
import { FILE_ACCEPT, type Document } from "@/core/documents/document.entity";
import type { Rental } from "@/core/rentals/rental.entity";
import { formatCurrency, formatCalendarDate, formatDateTime } from "@/lib/format";
import {
  cautionTypeLabel,
  inspectionTypeLabel,
  paymentMethodLabel,
  ratePeriodLabel,
  ratePeriodSuffix,
  weekdayLabel,
} from "@/lib/labels";
import {
  deleteCustomerDocumentAction,
  deleteCustomerInspectionAction,
  attachCustomerDocumentsAction,
} from "@/app/area-cliente/actions";

const CUSTOMER_DOC_SLUGS = ["comprovante-de-pagamento", "outro"];

function isClosed(status: Rental["status"]): boolean {
  return status === "RETURNED" || status === "CANCELLED";
}
function isContractCategory(slug: string | undefined): boolean {
  return slug === "contrato" || (slug?.startsWith("contrato-") ?? false);
}

export default async function CustomerRentalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const customer = await requireCustomer();

  let rental: Rental;
  try {
    rental = await container.rentals.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  if (rental.customer.id !== customer.id) notFound(); // not yours → 404

  const closed = isClosed(rental.status);

  const [
    rentalDocs,
    personalDocs,
    contracts,
    inspections,
    categories,
    vehicleDocs,
    reimbursements,
    maintenances,
  ] = await Promise.all([
    container.documents.listByOwner("RENTAL", id),
    container.documents.listByOwner("CUSTOMER", customer.id),
    container.contracts.listByRental(id),
    container.inspections.listByRental(id),
    container.documentCategories.listForOwner("RENTAL"),
    container.documents.listByOwner("VEHICLE", rental.vehicle.id),
    container.reimbursements.listByRental(id),
    container.maintenances.listByRental(id),
  ]);

  // Receipts per maintenance (to view what the customer attached).
  const maintenanceDocs = await Promise.all(
    maintenances.map((m) => container.documents.listByOwner("MAINTENANCE", m.id)),
  );
  const docsByMaintenance = new Map<string, Document[]>(
    maintenances.map((m, idx) => [m.id, maintenanceDocs[idx]]),
  );
  // Maintenances that already have a live (non-rejected) reimbursement.
  const reimbByMaintenance = new Map(
    reimbursements
      .filter((r) => r.maintenanceId && r.status !== "REJECTED")
      .map((r) => [r.maintenanceId as string, r]),
  );
  // CRLV do veículo — sempre visível para o locatário (somente leitura).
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

  const uploadCategories = categories
    .filter((c) => CUSTOMER_DOC_SLUGS.includes(c.slug))
    .map((c) => ({ id: c.id, name: c.name }));

  const info: [string, React.ReactNode][] = [
    [
      "Veículo",
      `${rental.vehicle.brand} ${rental.vehicle.model} · ${rental.vehicle.plate}`,
    ],
    ["Início", formatCalendarDate(rental.startDate)],
    [
      "Fim",
      rental.endDate ? formatCalendarDate(rental.endDate) : "Em aberto",
    ],
    [
      "Valor",
      `${formatCurrency(rental.rate)} · ${ratePeriodLabel(rental.ratePeriod)} (/${ratePeriodSuffix(rental.ratePeriod)})`,
    ],
    [
      "Forma de pagamento",
      rental.paymentMethod ? paymentMethodLabel(rental.paymentMethod) : "—",
    ],
    ["Dia de cobrança", weekdayLabel(rental.paymentWeekday)],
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
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/area-cliente">← Minhas locações</Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-mono text-xl font-bold">{rental.code}</h1>
        <RentalStatusBadge status={rental.status} />
      </div>

      {closed ? (
        <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
          Locação encerrada — somente leitura.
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
                    <p className="truncate text-sm font-medium">
                      {doc.filename}
                    </p>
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

      {/* CRLV do veículo (sempre visível, somente leitura) */}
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

      {/* Vistorias */}
      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Vistorias</CardTitle>
          {closed ? null : (
            <Button asChild size="sm">
              <Link href={`/area-cliente/locacoes/${id}/vistorias/nova`}>
                <ClipboardCheck className="mr-1 h-4 w-4" /> Realizar vistoria
              </Link>
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {inspections.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma vistoria nesta locação ainda.
            </p>
          ) : (
            <ul className="space-y-3">
              {inspections.map((insp) => {
                const mine = insp.performedByCustomerId === customer.id;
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
                    {mine && !closed ? (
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
          {closed ? null : <CustomerMaintenanceForm rentalId={id} />}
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
                const mine = m.performedByCustomerId === customer.id;
                const receipts = docsByMaintenance.get(m.id) ?? [];
                const reimb = reimbByMaintenance.get(m.id);
                return (
                  <li key={m.id} className="rounded-lg border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">
                        {formatCalendarDate(m.performedAt)}
                        {m.cost != null ? ` · ${formatCurrency(m.cost)}` : ""}
                      </span>
                      <Badge variant={mine ? "success" : "neutral"}>
                        {mine ? "Registrada por você" : "Registrada pela locadora"}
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
                    <div className="mt-2 flex items-center justify-end gap-2">
                      {reimb ? (
                        <span className="flex items-center gap-2 text-xs text-muted-foreground">
                          Reembolso:
                          <ReimbursementStatusBadge status={reimb.status} />
                        </span>
                      ) : mine && !closed && m.cost && m.cost > 0 ? (
                        <RequestReimbursementDialog
                          rentalId={id}
                          defaultPixKey={rental.customer.document}
                          maintenanceId={m.id}
                          fixedAmount={m.cost}
                          defaultReason={`Reembolso da manutenção: ${m.description ?? ""}`.trim()}
                          triggerLabel="Pedir reembolso"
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
          {closed ? null : (
            <RequestReimbursementDialog
              rentalId={id}
              defaultPixKey={rental.customer.document}
            />
          )}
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
                  <p className="mt-1 text-xs text-muted-foreground">{r.reason}</p>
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

      {/* Documentos da locação */}
      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Documentos da locação</CardTitle>
          {closed ? null : (
            <DocumentUploadDialog
              ownerType="RENTAL"
              ownerId={id}
              categories={uploadCategories}
              accept={FILE_ACCEPT}
              action={attachCustomerDocumentsAction}
              buttonLabel="Anexar"
              description="Envie comprovantes de pagamento ou fotos. Escolha o tipo de cada arquivo."
            />
          )}
        </CardHeader>
        <CardContent>
          {otherRentalDocs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum documento anexado.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {otherRentalDocs.map((doc) => {
                const mine = doc.uploadedByCustomerId === customer.id;
                return (
                  <li key={doc.id} className="flex items-center gap-3 p-3">
                    <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {doc.filename}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {doc.category?.name ?? "Documento"}
                        {mine ? " · enviado por você" : ""}
                      </p>
                    </div>
                    <FileViewDownload url={doc.url} filename={doc.filename} />
                    {mine && !closed ? (
                      <ConfirmActionButton
                        action={deleteCustomerDocumentAction}
                        hidden={{ documentId: doc.id, ownerId: id }}
                        title="Excluir documento?"
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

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
    </div>
  );
}
