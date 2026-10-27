import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Badge } from "@/components/atoms/badge";
import { DocumentUploadDialog } from "@/components/organisms/document-upload-dialog";
import { SignatureRequestsSection } from "@/components/organisms/signature-requests-section";
import { DocumentsList } from "@/components/organisms/documents-list";
import { DeleteCustomerButton } from "@/components/molecules/delete-customer-button";
import { CustomerCnhForm } from "@/components/organisms/customer-cnh-form";
import { ChargeCard } from "@/components/molecules/charge-card";
import { LinkInvoiceButton } from "@/components/molecules/link-invoice-button";
import { LinkChargeButton } from "@/components/molecules/link-charge-button";
import { CustomerMetricsToggle } from "@/components/molecules/customer-metrics-toggle";
import { CustomerTestToggle } from "@/components/molecules/customer-test-toggle";
import { WalletMethodsManager } from "@/components/organisms/wallet-methods-manager";
import {
  addCustomerWalletPixAction,
  previewCustomerWalletPixAction,
  removeCustomerWalletMethodAction,
  setDefaultCustomerWalletMethodAction,
} from "@/app/gestao/clientes/actions";
import { ChargesLiveRefresh } from "@/components/molecules/charges-live-refresh";
import { InvoicesLiveRefresh } from "@/components/molecules/invoices-live-refresh";
import { container } from "@/infra/container";
import {
  formatCalendarDate,
  formatCurrency,
  formatDateTime,
} from "@/lib/format";
import { NotFoundError } from "@/core/shared/errors";
import {
  FILE_ACCEPT,
  type Document,
} from "@/core/documents/document.entity";
import {
  customerAge,
  isCnhValid,
  type Customer,
} from "@/core/customers/customer.entity";

import type {
  AsaasChargeRef,
  AsaasInvoiceRef,
  AsaasNotification,
} from "@/core/ports/payment-read.port";
import {
  asaasChargeRow,
  manualChargeRow,
  sortChargeRows,
} from "@/lib/charge-view";
import { SettleChargeButton } from "@/components/molecules/settle-charge-button";
import { CorrectSettlementButton } from "@/components/molecules/correct-settlement-button";
import { CustomerDebtsCard } from "@/components/organisms/customer-debts-card";
import { ChargeAttachments } from "@/components/molecules/charge-attachments";
import type { RentalOption } from "@/components/molecules/rental-status-badge";
import { isManualPayment } from "@/core/payments/payment.entity";
import { ManualPaymentDialog } from "@/components/organisms/manual-payment-dialog";
import { CustomerNotificationsCard } from "@/components/organisms/customer-notifications-card";
import { invoiceStatusLabel } from "@/lib/labels";


const DOCUMENT_ACCEPT = FILE_ACCEPT;

function fmtDate(date: Date | null): string {
  return date ? formatCalendarDate(date) : "—";
}
function dateInput(date: Date | null): string {
  return date ? new Date(date).toISOString().slice(0, 10) : "";
}

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let customer: Customer;
  try {
    customer = await container.customers.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const [documents, categories]: [Document[], { id: string; name: string }[]] =
    await Promise.all([
      container.documents.listByOwner("CUSTOMER", id),
      container.documentCategories.listForOwner("CUSTOMER"),
    ]);

  // Débitos do cliente com a gente: o pago sai da parte da diária (derivado).
  const debtsOverview = await container.customerDebts.overview(id);
  const [debtDocs, debtCategories] = await Promise.all([
    container.documents.listByOwnerIds(
      "CUSTOMER_DEBT",
      debtsOverview.standings.map((s) => s.debt.id),
    ),
    container.documentCategories.listForOwner("CUSTOMER_DEBT"),
  ]);
  const docsByDebt = new Map<string, Document[]>();
  for (const doc of debtDocs) {
    docsByDebt.set(doc.ownerId, [...(docsByDebt.get(doc.ownerId) ?? []), doc]);
  }

  const walletMethods = await container.wallet.listByCustomer(id);
  const signatureRequests = await container.signatureRequests.listByOwner(
    "CUSTOMER",
    id,
  );

  // Notificações NO ASAAS (read-through) — best-effort, como as cobranças.
  let notifications: AsaasNotification[] = [];
  try {
    notifications = await container.billing.listNotifications(id);
  } catch {
    // Provedor fora do ar: o card explica que não deu para carregar.
  }

  // Charges AT ASAAS (read-through) — includes ones created outside our system.
  // Best-effort: a provider outage must not break the customer page.
  let asaasCharges: AsaasChargeRef[] = [];
  try {
    asaasCharges = await container.billing.listAsaasChargesForCustomer(id);
  } catch {
    // Asaas indisponível — segue sem as cobranças de lá (as manuais seguem).
  }

  // NOSSAS cobranças deste cliente (os dois canais). As manuais viram linha
  // própria (o Asaas não as conhece); as do gateway servem para achar o nosso
  // id por trás da cobrança do read-through — é ele que habilita anexo e baixa.
  const localCharges = await container.billing.listChargesForCustomer(id);
  const manualCharges = localCharges.filter(isManualPayment);
  const localByExternalId = new Map(
    localCharges.flatMap((c) => (c.externalId ? [[c.externalId, c] as const] : [])),
  );

  const [paymentDocs, paymentCategories] = await Promise.all([
    container.documents.listByOwnerIds(
      "PAYMENT",
      localCharges.map((c) => c.id),
    ),
    container.documentCategories.listForOwner("PAYMENT"),
  ]);
  const docsByPayment = new Map<string, typeof paymentDocs>();
  for (const doc of paymentDocs) {
    const list = docsByPayment.get(doc.ownerId) ?? [];
    list.push(doc);
    docsByPayment.set(doc.ownerId, list);
  }

  // NFs do cliente (read-through) + mapa rentalId→código, p/ rotular por locação.
  let invoices: AsaasInvoiceRef[] = [];
  let customerRentals: RentalOption[] = [];
  const rentalCodeById = new Map<string, string>();
  try {
    const [inv, rentals] = await Promise.all([
      container.billing.listInvoicesForCustomer(id),
      container.rentals.listByCustomer(id),
    ]);
    invoices = inv;
    customerRentals = rentals.map((r) => ({
      id: r.id,
      code: r.code,
      status: r.status,
    }));
    for (const r of rentals) rentalCodeById.set(r.id, r.code);
  } catch {
    // Asaas indisponível — segue sem a seção de NF.
  }

  const chargeRows = sortChargeRows([
    ...asaasCharges.map((c) =>
      asaasChargeRow(
        c,
        c.externalReference ? rentalCodeById.get(c.externalReference) : null,
        localByExternalId.get(c.id),
      ),
    ),
    ...manualCharges.map((c) =>
      manualChargeRow(c, c.rentalId ? rentalCodeById.get(c.rentalId) : null),
    ),
  ]);

  const info: [string, string][] = [
    ["E-mail", customer.email],
    ["Telefone", customer.phone],
    ["CPF", customer.document],
    ["Nacionalidade", customer.nationality ?? "—"],
    ["Estado civil", customer.maritalStatus ?? "—"],
    ["Profissão", customer.profession ?? "—"],
    // Idade só aparece quando a data de nascimento foi coletada.
    ...(customer.birthDate
      ? ([
          [
            "Idade",
            `${customerAge(customer.birthDate)} anos · ${formatCalendarDate(customer.birthDate)}`,
          ],
        ] as [string, string][])
      : []),
    ["RG", customer.rg ?? "—"],
    // Só aparece quando existe: linha vazia em ficha é ruído.
    ...(customer.emergencyContactName ||
    customer.emergencyContactPhone ||
    customer.emergencyContactEmail
      ? ([
          [
            "Contato de emergência",
            [
              customer.emergencyContactName,
              customer.emergencyContactRelation
                ? `(${customer.emergencyContactRelation})`
                : null,
              customer.emergencyContactPhone,
              customer.emergencyContactEmail,
            ]
              .filter(Boolean)
              .join(" · "),
          ],
        ] as [string, string][])
      : []),
    [
      "Endereço",
      [
        [customer.addressLine, customer.addressNumber]
          .filter(Boolean)
          .join(", "),
        customer.complement,
        customer.neighborhood,
        customer.city,
        customer.state,
        customer.zip,
      ]
        .filter(Boolean)
        .join(", ") || "—",
    ],
    [
      "Último acesso ao portal",
      customer.lastLoginAt ? formatDateTime(customer.lastLoginAt) : "nunca acessou",
    ],
  ];

  return (
    <div className="space-y-6">
      <ChargesLiveRefresh />
      <InvoicesLiveRefresh />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href="/gestao/clientes">← Clientes</Link>
          </Button>
          <h1 className="text-2xl font-bold">{customer.name}</h1>
          {customer.status === "PROSPECT" ? (
            <Badge variant="neutral" title="Cadastro sem contrato assinado">
              Cadastro
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link href={`/gestao/clientes/${id}/editar`}>Editar</Link>
          </Button>
          <DeleteCustomerButton customerId={id} customerName={customer.name} />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Dados</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {info.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 space-y-2 border-t pt-4">
            <CustomerMetricsToggle
              customerId={id}
              excluded={customer.excludeFromMetrics}
            />
            <CustomerTestToggle customerId={id} isTest={customer.isTest} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Métodos de pagamento (carteira)</CardTitle>
        </CardHeader>
        <CardContent>
          <WalletMethodsManager
            methods={walletMethods}
            customerId={id}
            addAction={addCustomerWalletPixAction}
            setDefaultAction={setDefaultCustomerWalletMethodAction}
            removeAction={removeCustomerWalletMethodAction}
            previewAction={previewCustomerWalletPixAction}
            prefill={{
              CPF: customer.document,
              EMAIL: customer.email,
              PHONE: customer.phone,
            }}
          />
        </CardContent>
      </Card>

      <CustomerNotificationsCard
        customerId={id}
        notifications={notifications}
        linked={Boolean(customer.asaasCustomerId)}
        contactEmail={customer.emergencyContactEmail}
      />

      <CustomerDebtsCard
        customerId={id}
        overview={debtsOverview}
        docsByDebt={docsByDebt}
        categories={debtCategories}
      />

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Histórico de cobranças</CardTitle>
          <ManualPaymentDialog
            customerId={id}
            rentalsByCustomer={{ [id]: customerRentals }}
            categories={paymentCategories}
          />
        </CardHeader>
        <CardContent>
          {chargeRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {customer.asaasCustomerId
                ? "Nenhuma cobrança no Asaas nem recebimento registrado."
                : "Nenhum recebimento registrado — e o cliente ainda não foi vinculado ao Asaas."}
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
                  invoiceMode="copy"
                  pix={row.pix}
                  attachments={
                    row.payment ? (
                      <ChargeAttachments
                        paymentId={row.payment.id}
                        documents={docsByPayment.get(row.payment.id) ?? []}
                        categories={paymentCategories}
                      />
                    ) : null
                  }
                  actions={
                    row.payment && row.open ? (
                      <SettleChargeButton
                        paymentId={row.payment.id}
                        customerId={id}
                        amountDue={row.amounts.amount}
                        atAsaas={Boolean(row.payment.externalId)}
                      />
                    ) : row.payment &&
                      isManualPayment(row.payment) &&
                      row.payment.paidAt &&
                      row.payment.paidValue != null ? (
                      <CorrectSettlementButton
                        paymentId={row.payment.id}
                        rentalId={row.payment.rentalId}
                        customerId={id}
                        paidValue={row.payment.paidValue}
                        paidAt={new Date(row.payment.paidAt)
                          .toISOString()
                          .slice(0, 10)}
                      />
                    ) : row.linkableChargeId ? (
                      <LinkChargeButton
                        chargeId={row.linkableChargeId}
                        customerId={id}
                        rentals={customerRentals}
                      />
                    ) : null
                  }
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Notas Fiscais</CardTitle>
        </CardHeader>
        <CardContent>
          {!customer.asaasCustomerId ? (
            <p className="text-sm text-muted-foreground">
              Cliente ainda não vinculado ao Asaas.
            </p>
          ) : invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma nota fiscal.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {invoices.map((inv) => {
                const rentalCode = inv.externalReference
                  ? rentalCodeById.get(inv.externalReference)
                  : null;
                return (
                  <li
                    key={inv.id}
                    className="flex flex-wrap items-center gap-3 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {formatCurrency(inv.value)}
                        {inv.number ? ` · NF ${inv.number}` : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {inv.effectiveDate
                          ? formatCalendarDate(new Date(inv.effectiveDate))
                          : "—"}
                        {rentalCode ? ` · ${rentalCode}` : ""}
                      </p>
                    </div>
                    {!rentalCode &&
                    !["CANCELED", "ERROR"].includes(inv.status) ? (
                      <LinkInvoiceButton
                        invoiceId={inv.id}
                        customerId={id}
                        rentals={customerRentals}
                      />
                    ) : null}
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
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>CNH</CardTitle>
          <CardDescription>
            {isCnhValid(customer)
              ? `Válida até ${fmtDate(customer.driverLicenseValidUntil)}.`
              : "Sem CNH válida — obrigatória para gerar contrato."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CustomerCnhForm
            customerId={id}
            defaultNumber={customer.driverLicense ?? ""}
            defaultIssued={dateInput(customer.driverLicenseIssuedAt)}
            defaultValid={dateInput(customer.driverLicenseValidUntil)}
          />
        </CardContent>
      </Card>

      <SignatureRequestsSection
        requests={signatureRequests}
        emptyHint="Nenhum documento deste cliente foi posto em assinatura. Marque “Assinável” ao anexar um PDF, ou use o ícone de caneta num PDF já anexado."
      />

      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Documentos</CardTitle>
          <DocumentUploadDialog
            ownerType="CUSTOMER"
            ownerId={id}
            categories={categories}
            accept={DOCUMENT_ACCEPT}
            buttonLabel="Anexar documentos"
          />
        </CardHeader>
        <CardContent>
          <DocumentsList
            documents={documents}
            ownerType="CUSTOMER"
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
