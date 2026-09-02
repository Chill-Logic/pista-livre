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
import { DocumentsList } from "@/components/organisms/documents-list";
import { DeleteCustomerButton } from "@/components/molecules/delete-customer-button";
import { CustomerCnhForm } from "@/components/organisms/customer-cnh-form";
import { AsaasChargePix } from "@/components/molecules/asaas-charge-pix";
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
  chargeAmountDue,
} from "@/lib/format";
import { NotFoundError } from "@/core/shared/errors";
import {
  FILE_ACCEPT,
  type Document,
} from "@/core/documents/document.entity";
import { isCnhValid, type Customer } from "@/core/customers/customer.entity";
import { mapAsaasStatus, type PaymentStatus } from "@/core/payments/payment.entity";
import type {
  AsaasChargeRef,
  AsaasInvoiceRef,
} from "@/core/ports/payment-read.port";
import {
  invoiceStatusLabel,
  paymentMethodLabel,
  paymentStatusLabel,
} from "@/lib/labels";

const DOCUMENT_ACCEPT = FILE_ACCEPT;

const CHARGE_BADGE_VARIANT: Record<
  PaymentStatus,
  "success" | "warning" | "destructive" | "neutral"
> = {
  RECEIVED: "success",
  CONFIRMED: "success",
  OVERDUE: "warning",
  FAILED: "destructive",
  REFUNDED: "neutral",
  PENDING: "neutral",
};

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

  const walletMethods = await container.wallet.listByCustomer(id);

  // Charges AT ASAAS (read-through) — includes ones created outside our system.
  // Best-effort: a provider outage must not break the customer page.
  let asaasCharges: AsaasChargeRef[] = [];
  try {
    asaasCharges = await container.billing.listAsaasChargesForCustomer(id);
  } catch {
    // Asaas indisponível — segue sem a seção de cobranças.
  }

  // NFs do cliente (read-through) + mapa rentalId→código, p/ rotular por locação.
  let invoices: AsaasInvoiceRef[] = [];
  let customerRentals: { id: string; code: string }[] = [];
  const rentalCodeById = new Map<string, string>();
  try {
    const [inv, rentals] = await Promise.all([
      container.billing.listInvoicesForCustomer(id),
      container.rentals.listByCustomer(id),
    ]);
    invoices = inv;
    customerRentals = rentals.map((r) => ({ id: r.id, code: r.code }));
    for (const r of rentals) rentalCodeById.set(r.id, r.code);
  } catch {
    // Asaas indisponível — segue sem a seção de NF.
  }

  const info: [string, string][] = [
    ["E-mail", customer.email],
    ["Telefone", customer.phone],
    ["CPF", customer.document],
    ["Nacionalidade", customer.nationality ?? "—"],
    ["Estado civil", customer.maritalStatus ?? "—"],
    ["Profissão", customer.profession ?? "—"],
    ["RG", customer.rg ?? "—"],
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

      <Card>
        <CardHeader>
          <CardTitle>Histórico de cobranças</CardTitle>
        </CardHeader>
        <CardContent>
          {!customer.asaasCustomerId ? (
            <p className="text-sm text-muted-foreground">
              Cliente ainda não vinculado ao Asaas.
            </p>
          ) : asaasCharges.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma cobrança no Asaas.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border">
              {asaasCharges.map((c) => {
                const status = mapAsaasStatus(c.status);
                const method =
                  c.billingType && c.billingType !== "UNDEFINED"
                    ? paymentMethodLabel(c.billingType)
                    : "A definir";
                const rentalCode = c.externalReference
                  ? rentalCodeById.get(c.externalReference)
                  : null;
                const { total, surcharge } = chargeAmountDue(
                  c.value,
                  c.interestValue,
                );
                return (
                  <li key={c.id} className="p-3">
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {formatCurrency(total)}
                          {c.description ? ` · ${c.description}` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {method}
                          {c.dueDate
                            ? ` · vence ${formatCalendarDate(new Date(c.dueDate))}`
                            : ""}
                          {rentalCode ? ` · ${rentalCode}` : ""}
                        </p>
                        {surcharge > 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {formatCurrency(c.value)} +{" "}
                            {formatCurrency(surcharge)} de multa/juros
                          </p>
                        ) : null}
                      </div>
                      {!rentalCode ? (
                        <LinkChargeButton
                          chargeId={c.id}
                          customerId={id}
                          rentals={customerRentals}
                        />
                      ) : null}
                      <Badge variant={CHARGE_BADGE_VARIANT[status]}>
                        {paymentStatusLabel(status)}
                      </Badge>
                      {c.invoiceUrl ? (
                        <Button asChild variant="outline" size="sm">
                          <a
                            href={c.invoiceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Abrir fatura
                          </a>
                        </Button>
                      ) : null}
                    </div>
                    {c.pix ? <AsaasChargePix pix={c.pix} /> : null}
                  </li>
                );
              })}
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
          />
        </CardContent>
      </Card>
    </div>
  );
}
