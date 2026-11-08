import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, Eye } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { SignatureRequestsSection } from "@/components/organisms/signature-requests-section";
import { DocumentsList } from "@/components/organisms/documents-list";
import { MaintenanceList } from "@/components/organisms/maintenance-list";
import { maintenanceRow } from "@/lib/maintenance-view";
import { RentalStatusPanel } from "@/components/organisms/rental-status-panel";
import { ChargeFormDialog } from "@/components/organisms/charge-form-dialog";
import { ChargesLiveRefresh } from "@/components/molecules/charges-live-refresh";
import { InvoicesLiveRefresh } from "@/components/molecules/invoices-live-refresh";
import { ChargeCard } from "@/components/molecules/charge-card";
import { DeleteChargeButton } from "@/components/molecules/delete-charge-button";
import { WaivedDayRow } from "@/components/molecules/waived-day-row";
import { EditChargeButton } from "@/components/molecules/edit-charge-button";
import { SettleChargeButton } from "@/components/molecules/settle-charge-button";
import { CorrectSettlementButton } from "@/components/molecules/correct-settlement-button";
import { ChargeReferenceDateButton } from "@/components/molecules/charge-reference-date-button";
import { ChargeAttachments } from "@/components/molecules/charge-attachments";
import { ManualPaymentDialog } from "@/components/organisms/manual-payment-dialog";
import {
  createChargeAction,
  createCautionChargesAction,
  createInstallmentChargesAction,
  issueInvoiceAction,
} from "@/app/gestao/locacoes/actions";
import { planCautionCharges } from "@/core/rentals/caution-plan";
import { nextRentDueDate } from "@/core/rentals/rent-schedule";
import { reconcileRent } from "@/core/rentals/rent-reconciliation";
import { buildRentStatement } from "@/core/rentals/rent-statement";
import {
  todayCalendarInBrasilia,
  todayISOInBrasilia,
} from "@/core/shared/date";
import { RentReconciliationCard } from "@/components/organisms/rent-reconciliation-card";
import { RentReceiptsCard } from "@/components/organisms/rent-receipts-card";
import { RateSegmentsCard } from "@/components/organisms/rate-segments-card";
import {
  firstUncoveredDay,
  isoDay,
  rateSegmentsOf,
} from "@/core/rentals/rate-segments";
import { AutoBillingToggle } from "@/components/organisms/auto-billing-toggle";
import { BillingSkipDaysDialog } from "@/components/molecules/billing-skip-days-dialog";
import { EmitInvoiceDialog } from "@/components/organisms/emit-invoice-dialog";
import { CancelInvoiceButton } from "@/components/molecules/cancel-invoice-button";
import type { AsaasInvoiceRef } from "@/core/ports/payment-read.port";
import { CopyLinkButton } from "@/components/molecules/copy-link-button";
import { DeleteRentalButton } from "@/components/molecules/delete-rental-button";
import { DeleteContractButton } from "@/components/molecules/delete-contract-button";
import { DeleteDocumentButton } from "@/components/molecules/delete-document-button";
import { FileViewDownload } from "@/components/molecules/file-view-download";
import { RenameDocumentButton } from "@/components/molecules/rename-document-button";
import { MakeSignableButton } from "@/components/molecules/make-signable-button";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import {
  FILE_ACCEPT,
  type Document,
} from "@/core/documents/document.entity";
import type { Rental } from "@/core/rentals/rental.entity";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatCalendarDate,
} from "@/lib/format";
import {
  cautionTypeLabel,
  inspectionTypeLabel,
  paymentMethodLabel,
  paymentPurposeLabel,
  invoiceStatusLabel,
  ratePeriodLabel,
  ratePeriodSuffix,
  rentBillingTimingLabel,
  weekdayLabel,
  billingDayLabel,
} from "@/lib/labels";
import {
  isManualPayment,
  isSurchargeFreePayment,
  paymentAmounts,
} from "@/core/payments/payment.entity";

const DOCUMENT_ACCEPT = FILE_ACCEPT;

function fmtDate(date: Date | null): string {
  return date ? formatCalendarDate(date) : "—";
}

/** yyyy-mm-dd da query (filtro de período); qualquer outra coisa vira "". */
function dateParam(value: string | string[] | undefined): string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value
    : "";
}

export default async function RentalDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  // Filtro de período da conciliação (e do extrato do cliente).
  const period = { from: dateParam(query.de), through: dateParam(query.ate) };

  let rental: Rental;
  try {
    rental = await container.rentals.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const [
    documents,
    categories,
    contracts,
    inspections,
    users,
    maintenances,
    vehicleDocs,
    charges,
    signatureRequests,
    latestRentDue,
    lastRentCharge,
    rentReceipts,
  ] = await Promise.all([
    container.documents.listByOwner("RENTAL", id),
    container.documentCategories.listForOwner("RENTAL"),
    container.contracts.listByRental(id),
    container.inspections.listByRental(id),
    container.users.list(),
    container.maintenances.listByRental(id),
    container.documents.listByOwner("VEHICLE", rental.vehicle.id),
    container.billing.listChargesByRental(id),
    container.signatureRequests.listByOwner("RENTAL", id),
    container.billing.latestRentDueDate(id),
    container.billing.latestRentCharge(id),
    container.rentReceipts.listForRental(id),
  ]);

  // Anexos das cobranças (comprovante de pix, recibo) — numa query só, não uma
  // por cobrança.
  const [paymentDocs, paymentCategories] = await Promise.all([
    container.documents.listByOwnerIds(
      "PAYMENT",
      charges.map((c) => c.id),
    ),
    container.documentCategories.listForOwner("PAYMENT"),
  ]);
  const docsByPayment = new Map<string, typeof paymentDocs>();
  for (const doc of paymentDocs) {
    const list = docsByPayment.get(doc.ownerId) ?? [];
    list.push(doc);
    docsByPayment.set(doc.ownerId, list);
  }

  const nextRentDue = nextRentDueDate(rental, new Date());
  // Diária: devido (dias que cobram × diária) contra pago, sem multa/juros.
  const reconcileInput = {
    rental,
    charges,
    receipts: rentReceipts.receipts,
    today: todayCalendarInBrasilia(),
    period: {
      from: period.from ? new Date(`${period.from}T00:00:00Z`) : null,
      through: period.through ? new Date(`${period.through}T00:00:00Z`) : null,
    },
  };
  const rentReconciliation = reconcileRent(reconcileInput);
  // Débitos do cliente: quanto dos pagamentos desta locação (no período da
  // conciliação) foi para débito, e se a fila já quitou.
  const debts = await container.customerDebts.overview(rental.customer.id);
  const debtPart =
    debts && rentReconciliation
      ? debts.applied
          .filter(
            (a) =>
              a.rentalId === id &&
              a.date >= rentReconciliation.from &&
              a.date <= rentReconciliation.through,
          )
          .reduce((sum, a) => sum + a.toDebt, 0)
      : 0;
  // Mesma conta do extrato do cliente: os pix abatem a diária mais antiga.
  const rentStatement = buildRentStatement(reconcileInput);
  // Linha do tempo das cobranças: por vencimento (mais recente no topo), com
  // os dias abonados intercalados — senão o dia abonado vira um buraco
  // inexplicado na sequência da diária.
  type TimelineEntry =
    | { kind: "charge"; charge: (typeof charges)[number] }
    | { kind: "waived"; day: (typeof rental.billingWaivedDays)[number] };
  const entryDay = (e: TimelineEntry) =>
    e.kind === "waived"
      ? e.day.date
      : new Date(e.charge.dueDate ?? e.charge.createdAt)
          .toISOString()
          .slice(0, 10);
  const timeline: TimelineEntry[] = [
    ...charges.map((charge) => ({ kind: "charge" as const, charge })),
    ...rental.billingWaivedDays.map((day) => ({ kind: "waived" as const, day })),
  ].sort((a, b) => entryDay(b).localeCompare(entryDay(a)));

  const nextRentDueISO = nextRentDue
    ? nextRentDue.toISOString().slice(0, 10)
    : "";

  // NF: aggregate rent charges by month + caução total (for the emit dialog),
  // and read-through the customer's invoices (best-effort).
  const rentByMonth = new Map<string, number>();
  for (const c of charges) {
    if (c.purpose === "RENT" && c.dueDate) {
      const key = new Date(c.dueDate).toISOString().slice(0, 7);
      rentByMonth.set(key, (rentByMonth.get(key) ?? 0) + c.amount);
    }
  }
  const monthFmt = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const rentMonths = [...rentByMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, sum]) => ({
      key,
      label: monthFmt.format(new Date(`${key}-01T00:00:00Z`)),
      sum,
    }));
  const cautionSum = charges
    .filter((c) => c.purpose === "CAUTION")
    .reduce((sum, c) => sum + c.amount, 0);

  let invoices: AsaasInvoiceRef[] = [];
  try {
    invoices = await container.billing.listInvoicesForCustomer(
      rental.customer.id,
    );
  } catch {
    // Asaas indisponível — a seção de NF fica vazia.
  }
  // Only this rental's NFs (tied via externalReference = rentalId).
  const rentalInvoices = invoices.filter((inv) => inv.externalReference === id);
  const userNameById = new Map(users.map((u) => [u.id, u.name]));
  // The vehicle's CRLV is always surfaced on the rental (lessee needs access).
  const crlvDocs = vehicleDocs.filter((d) => d.category?.slug === "crlv");
  const docById = new Map<string, Document>(documents.map((d) => [d.id, d]));
  const contractStatusPt: Record<string, string> = {
    DRAFT: "Rascunho",
    SENT: "Enviado para assinatura",
    SIGNED: "Assinado",
    VOID: "Cancelado",
  };

  // Contract-related documents (e.g. the signed PDF attached on retroactive
  // rentals) belong in the "Contratos" section, not the generic list. A doc is
  // contract-related when it's a generated contract's PDF or sits under a
  // "Contrato…" category.
  const isContractCategory = (slug: string | undefined) =>
    slug === "contrato" || (slug?.startsWith("contrato-") ?? false);
  const contractPdfIds = new Set(
    contracts.map((c) => c.documentId).filter((v): v is string => Boolean(v)),
  );
  // Documento que está em assinatura aparece SÓ na seção Assinaturas, que é
  // onde se acompanha o ciclo dele. Além de evitar a duplicidade, tira daqui o
  // botão de excluir: apagar o PDF derrubaria o pedido junto (a FK é CASCADE).
  const inSignature = new Set(signatureRequests.map((r) => r.documentId));
  const contractsToShow = contracts.filter(
    (c) => !c.documentId || !inSignature.has(c.documentId),
  );
  const contractDocs = documents.filter(
    (d) =>
      !contractPdfIds.has(d.id) &&
      !inSignature.has(d.id) &&
      isContractCategory(d.category?.slug),
  );
  const otherDocuments = documents.filter(
    (d) => !contractPdfIds.has(d.id) && !isContractCategory(d.category?.slug),
  );

  const cautionSummary =
    rental.cautionType != null
      ? `${cautionTypeLabel(rental.cautionType)}${
          rental.cautionTotal != null
            ? ` · ${formatCurrency(rental.cautionTotal)}`
            : ""
        }`
      : "—";

  const caution: React.ReactNode =
    rental.cautionType === "WEEKLY" ? (
      <span>
        {cautionSummary}
        {rental.cautionInstallmentValue != null ? (
          <span className="block text-xs font-normal text-muted-foreground">
            Parcelas de {formatCurrency(rental.cautionInstallmentValue)}
            {rental.cautionWeekday != null
              ? ` às ${weekdayLabel(rental.cautionWeekday).toLowerCase()}`
              : ""}
          </span>
        ) : null}
      </span>
    ) : rental.cautionType === "INSTALLMENTS" &&
      rental.cautionInstallments?.length ? (
      <span>
        {cautionSummary}
        <span className="mt-1 block space-y-0.5 text-xs font-normal text-muted-foreground">
          {rental.cautionInstallments.map((it, i) => (
            <span key={i} className="block">
              {it.label}: {formatCurrency(it.amount)}
              {it.dueDate
                ? ` · ${formatCalendarDate(it.dueDate)}`
                : ""}
            </span>
          ))}
        </span>
      </span>
    ) : (
      cautionSummary
    );

  const info: [string, React.ReactNode][] = [
    [
      "Cliente",
      <Link
        key="c"
        href={`/gestao/clientes/${rental.customer.id}`}
        className="hover:text-primary"
      >
        {rental.customer.name} · {rental.customer.document}
      </Link>,
    ],
    [
      "Veículo",
      <Link
        key="v"
        href={`/gestao/veiculos/${rental.vehicle.id}`}
        className="hover:text-primary"
      >
        {rental.vehicle.brand} {rental.vehicle.model} · {rental.vehicle.plate}
      </Link>,
    ],
    ["Início", fmtDate(rental.startDate)],
    ["Fim", rental.endDate ? fmtDate(rental.endDate) : "Em aberto"],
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
        skipWeekdays: rental.billingSkipWeekdays,
        start: rental.startDate,
      }),
    ],
    ["Caução", caution],
    ["Origem", rental.source === "MANUAL" ? "Retroativo (histórico)" : "Sistema"],
    ["Observações", rental.notes ?? "—"],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href="/gestao/locacoes">← Locações</Link>
          </Button>
          <h1 className="font-mono text-2xl font-bold">{rental.code}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link href={`/gestao/locacoes/${id}/como-cliente`}>
              <Eye className="mr-1 h-4 w-4" /> Ver como cliente
            </Link>
          </Button>
          <CopyLinkButton
            path={`/area-cliente/locacoes/${id}`}
            label="Copiar link do cliente"
          />
          <Button asChild variant="outline">
            <Link href={`/gestao/locacoes/${id}/editar`}>Editar</Link>
          </Button>
          <DeleteRentalButton rentalId={id} rentalCode={rental.code} />
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Detalhes</CardTitle>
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

        <Card>
          <CardHeader>
            <CardTitle>Status</CardTitle>
          </CardHeader>
          <CardContent>
            <RentalStatusPanel rentalId={id} initialStatus={rental.status} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Contratos</CardTitle>
          {rental.source === "MANUAL" ? null : (
            <Button asChild>
              <Link href={`/gestao/locacoes/${id}/contrato/novo`}>
                Gerar contrato
              </Link>
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {contractsToShow.length === 0 && contractDocs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {inSignature.size > 0
                ? "Os contratos desta locação estão em Assinaturas."
                : rental.source === "MANUAL"
                  ? "Locação retroativa — anexe o contrato assinado em Documentos."
                  : "Nenhum contrato gerado ainda."}
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {contractsToShow.map((c) => {
                const doc = c.documentId ? docById.get(c.documentId) : null;
                return (
                  <li key={c.id} className="flex items-center gap-3 p-3">
                    <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {doc?.filename ?? "Contrato"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {contractStatusPt[c.status] ?? c.status} ·{" "}
                        {formatDate(c.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      {doc ? (
                        <>
                          <FileViewDownload
                            url={doc.url}
                            filename={doc.filename}
                          />
                          {/* O contrato é o documento que MAIS vai a
                              assinatura; sem isto aqui só dava pra torná-lo
                              assinável pela lista genérica de documentos — onde
                              ele nem aparece (mora nesta seção). */}
                          <MakeSignableButton
                            documentId={doc.id}
                            contentType={doc.contentType}
                            filename={doc.filename}
                          />
                          <RenameDocumentButton
                            documentId={doc.id}
                            ownerType="RENTAL"
                            ownerId={id}
                            filename={doc.filename}
                          />
                        </>
                      ) : null}
                      <DeleteContractButton contractId={c.id} rentalId={id} />
                    </div>
                  </li>
                );
              })}
              {contractDocs.map((doc) => (
                <li key={doc.id} className="flex items-center gap-3 p-3">
                  <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {doc.filename}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {doc.category?.name ?? "Contrato"} ·{" "}
                      {formatDate(doc.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <FileViewDownload url={doc.url} filename={doc.filename} />
                    <MakeSignableButton
                      documentId={doc.id}
                      contentType={doc.contentType}
                      filename={doc.filename}
                    />
                    <RenameDocumentButton
                      documentId={doc.id}
                      ownerType="RENTAL"
                      ownerId={id}
                      filename={doc.filename}
                    />
                    <DeleteDocumentButton
                      documentId={doc.id}
                      ownerType="RENTAL"
                      ownerId={id}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <SignatureRequestsSection
        requests={signatureRequests}
        emptyHint="Nenhum documento desta locação foi posto em assinatura. Marque “Assinável” ao anexar um PDF, ou use o ícone de caneta num PDF já anexado."
      />

      {rentReconciliation ? (
        <RentReconciliationCard
          rentalId={id}
          reconciliation={rentReconciliation}
          waivedDays={rental.billingWaivedDays}
          credits={rental.rentCredits}
          paidThrough={rentStatement?.paidThrough ?? null}
          period={period}
          debtPart={debtPart}
        />
      ) : null}

      <RateSegmentsCard
        rentalId={id}
        segments={rateSegmentsOf(rental)}
        today={todayISOInBrasilia()}
        firstUncovered={isoDay(
          firstUncoveredDay(rental, lastRentCharge, todayCalendarInBrasilia()),
        )}
        timing={rental.rentBillingTiming}
        autoBilling={rental.autoBillingEnabled}
        debtsSettled={
          debts.standings.length > 0 && debts.totalBalance <= 0
        }
      />

      <RentReceiptsCard
        rentalId={id}
        receipts={rentReceipts.receipts}
        credit={rentReceipts.credit}
      />

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Cobranças</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <ManualPaymentDialog
              customerId={rental.customer.id}
              rentalId={id}
              categories={paymentCategories}
            />
            <ChargeFormDialog
              rentalId={id}
              context={{
                code: rental.code,
                ratePeriod: rental.ratePeriod,
                rate: rental.rate,
                vehicle: rental.vehicle,
              }}
              cautionPlan={planCautionCharges(rental)}
              chargeAction={createChargeAction}
              cautionAction={createCautionChargesAction}
              installmentAction={createInstallmentChargesAction}
            />
          </div>
        </CardHeader>
        <CardContent>
          <ChargesLiveRefresh rentalId={id} />
          <InvoicesLiveRefresh rentalId={id} />
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
            <div>
              <p className="text-sm font-medium">
                Cobrança automática de aluguel
              </p>
              <p className="text-xs text-muted-foreground">
                {rentBillingTimingLabel(rental.rentBillingTiming)}
              </p>
              {rental.ratePeriod === "DAILY" ? (
                <BillingSkipDaysDialog
                  rentalId={id}
                  skipWeekdays={rental.billingSkipWeekdays}
                />
              ) : null}
            </div>
            <AutoBillingToggle
              rentalId={id}
              enabled={rental.autoBillingEnabled}
              channel={rental.billingChannel}
              canEnable={rental.status === "ACTIVE"}
              timingLabel={rentBillingTimingLabel(rental.rentBillingTiming)}
              ratePeriod={rental.ratePeriod}
              nextDueISO={nextRentDueISO}
            />
          </div>
          {timeline.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma cobrança emitida nesta locação.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {timeline.map((entry) => {
                if (entry.kind === "waived") {
                  return (
                    <WaivedDayRow
                      key={`waived-${entry.day.date}`}
                      date={entry.day.date}
                      reason={entry.day.reason}
                    />
                  );
                }
                const c = entry.charge;
                const open = c.status === "PENDING" || c.status === "OVERDUE";
                const amounts = paymentAmounts(c);
                // Recebimento por fora: deixa explícito que o dinheiro não
                // passou pelo Asaas (não há fatura, pix nem extrato de lá).
                const manual = isManualPayment(c);
                const dayISO = (d: Date | null) =>
                  d ? new Date(d).toISOString().slice(0, 10) : "";
                // De que dia é a cobrança, quando não é o do vencimento.
                const reference = c.referenceDate
                  ? `referente a ${formatCalendarDate(c.referenceDate)}`
                  : null;
                const referenceButton =
                  c.purpose === "RENT" && c.dueDate ? (
                    <ChargeReferenceDateButton
                      paymentId={c.id}
                      rentalId={id}
                      referenceDate={dayISO(c.referenceDate)}
                      dueDate={dayISO(c.dueDate)}
                    />
                  ) : null;
                return (
                  <ChargeCard
                    key={c.id}
                    title={paymentPurposeLabel(c.purpose)}
                    methodLabel={paymentMethodLabel(c.method)}
                    dueDate={c.dueDate}
                    status={c.status}
                    amounts={amounts}
                    paidAtLabel={c.paidAt ? formatCalendarDate(c.paidAt) : null}
                    meta={
                      [
                        manual ? "Fora do Asaas" : null,
                        manual && c.settledByReceipt ? "baixa pelos pix recebidos" : null,
                        manual ? c.label : null,
                        reference,
                      ]
                        .filter(Boolean)
                        .join(" · ") || null
                    }
                    surchargeLabel={
                      isSurchargeFreePayment(c)
                        ? "a mais (adiantamento)"
                        : undefined
                    }
                    invoiceUrl={c.invoiceUrl}
                    invoiceMode="copy"
                    pix={c.pix}
                    attachments={
                      <ChargeAttachments
                        paymentId={c.id}
                        documents={docsByPayment.get(c.id) ?? []}
                        categories={paymentCategories}
                      />
                    }
                    actions={
                      // Valor/vencimento só mudam enquanto NÃO está paga; os
                      // anexos (acima) seguem livres depois.
                      open ? (
                        <>
                          {referenceButton}
                          <SettleChargeButton
                            paymentId={c.id}
                            rentalId={id}
                            customerId={rental.customer.id}
                            amountDue={amounts.amount}
                            atAsaas={Boolean(c.externalId)}
                          />
                          <EditChargeButton
                            paymentId={c.id}
                            rentalId={id}
                            amount={c.amount}
                            dueDate={
                              c.dueDate
                                ? new Date(c.dueDate).toISOString().slice(0, 10)
                                : ""
                            }
                          />
                          <DeleteChargeButton paymentId={c.id} rentalId={id} />
                        </>
                      ) : c.settledByReceipt ? (
                        referenceButton
                      ) : manual &&
                        c.paidAt &&
                        c.paidValue != null ? (
                        // Manual paga: corrigir ou apagar o lançamento é só
                        // local (nada a desfazer no gateway).
                        <>
                          {referenceButton}
                          <CorrectSettlementButton
                            paymentId={c.id}
                            rentalId={id}
                            customerId={rental.customer.id}
                            paidValue={c.paidValue}
                            paidAt={new Date(c.paidAt).toISOString().slice(0, 10)}
                          />
                          <DeleteChargeButton
                            paymentId={c.id}
                            rentalId={id}
                            paid
                          />
                        </>
                      ) : (
                        referenceButton
                      )
                    }
                  />
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Notas Fiscais</CardTitle>
          <EmitInvoiceDialog
            rentalId={id}
            context={{
              code: rental.code,
              ratePeriod: rental.ratePeriod,
              vehicle: rental.vehicle,
            }}
            rentMonths={rentMonths}
            cautionSum={cautionSum}
            action={issueInvoiceAction}
          />
        </CardHeader>
        <CardContent>
          {rentalInvoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma nota fiscal emitida.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {rentalInvoices.map((inv) => (
                <li key={inv.id} className="flex items-center gap-3 p-3">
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
                  <Badge
                    variant={
                      inv.status === "AUTHORIZED"
                        ? "success"
                        : inv.status === "ERROR" || inv.status === "CANCELED"
                          ? "destructive"
                          : "neutral"
                    }
                  >
                    {invoiceStatusLabel(inv.status)}
                  </Badge>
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
                  {["AUTHORIZED", "SCHEDULED", "SYNCHRONIZED"].includes(
                    inv.status,
                  ) ? (
                    <CancelInvoiceButton invoiceId={inv.id} rentalId={id} />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Vistorias</CardTitle>
          <Button asChild variant="outline">
            <Link href={`/gestao/veiculos/${rental.vehicle.id}/vistorias/nova`}>
              Nova vistoria
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {inspections.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma vistoria nesta locação.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {inspections.map((insp) => {
                const who = insp.performedByUserId
                  ? `Agente · ${userNameById.get(insp.performedByUserId) ?? "—"}`
                  : insp.performedByCustomerId
                    ? `Locatário · ${rental.customer.name}`
                    : "—";
                return (
                  <li key={insp.id}>
                    <Link
                      href={`/gestao/veiculos/${rental.vehicle.id}/vistorias/${insp.id}`}
                      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {formatDateTime(insp.createdAt)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {inspectionTypeLabel(insp.type)} · {who}
                        </p>
                      </div>
                      <Badge
                        variant={
                          insp.performedByCustomerId ? "success" : "neutral"
                        }
                      >
                        {insp.performedByCustomerId ? "Locatário" : "Agente"}
                      </Badge>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Manutenções</CardTitle>
          <Button asChild variant="outline">
            <Link href={`/gestao/manutencoes/nova?rentalId=${id}`}>
              Registrar manutenção
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {maintenances.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma manutenção nesta locação.
            </p>
          ) : (
            <MaintenanceList items={maintenances.map((m) => maintenanceRow(m))} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>CRLV do veículo</CardTitle>
        </CardHeader>
        <CardContent>
          {crlvDocs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              CRLV não cadastrado no veículo.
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
                  <RenameDocumentButton
                    documentId={doc.id}
                    ownerType="VEHICLE"
                    ownerId={rental.vehicle.id}
                    filename={doc.filename}
                  />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Documentos</CardTitle>
          <DocumentUploadDialog
            ownerType="RENTAL"
            ownerId={id}
            categories={categories}
            accept={DOCUMENT_ACCEPT}
            buttonLabel="Anexar documentos"
          />
        </CardHeader>
        <CardContent>
          <DocumentsList
            documents={otherDocuments}
            ownerType="RENTAL"
            ownerId={id}
            categories={categories}
            signatures={signatureRequests.map((r) => ({
              documentId: r.documentId,
              requestId: r.id,
              status: r.status,
            }))}
          />
        </CardContent>
      </Card>
    </div>
  );
}
