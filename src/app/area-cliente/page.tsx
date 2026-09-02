import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Badge } from "@/components/atoms/badge";
import { Button } from "@/components/atoms/button";
import { RentalStatusBadge } from "@/components/molecules/rental-status-badge";
import { AsaasChargePix } from "@/components/molecules/asaas-charge-pix";
import { ChargesLiveRefresh } from "@/components/molecules/charges-live-refresh";
import { InvoicesLiveRefresh } from "@/components/molecules/invoices-live-refresh";
import { WalletMethodsManager } from "@/components/organisms/wallet-methods-manager";
import {
  addWalletPixAction,
  previewWalletPixAction,
  removeWalletMethodAction,
  setDefaultWalletMethodAction,
} from "@/app/area-cliente/actions";
import { container } from "@/infra/container";
import { requireCustomer } from "@/lib/customer-auth";
import { formatCurrency, formatCalendarDate, chargeAmountDue } from "@/lib/format";
import {
  paymentMethodLabel,
  paymentStatusLabel,
  ratePeriodSuffix,
} from "@/lib/labels";
import { mapAsaasStatus, type PaymentStatus } from "@/core/payments/payment.entity";
import type {
  AsaasChargeRef,
  AsaasInvoiceRef,
} from "@/core/ports/payment-read.port";
import type { Rental } from "@/core/rentals/rental.entity";
import { rentalFinancialVisible } from "@/core/rentals/rental.entity";

function isClosed(status: Rental["status"]): boolean {
  return (
    status === "RETURNED" || status === "CANCELLED" || status === "WITHDRAWN"
  );
}

function period(r: Rental): string {
  const start = formatCalendarDate(r.startDate);
  return r.endDate ? `${start} – ${formatCalendarDate(r.endDate)}` : `${start} · em aberto`;
}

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

function RentalCard({ rental }: { rental: Rental }) {
  return (
    <Link
      href={`/area-cliente/locacoes/${rental.id}`}
      className="block rounded-lg border bg-card p-4 transition-colors hover:border-primary/40"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-sm font-medium">{rental.code}</span>
        <RentalStatusBadge status={rental.status} />
      </div>
      <p className="mt-2 text-sm font-medium">
        {rental.vehicle.brand} {rental.vehicle.model}
        <span className="text-muted-foreground"> · {rental.vehicle.plate}</span>
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{period(rental)}</p>
      <p className="mt-2 text-sm font-semibold text-primary">
        {formatCurrency(rental.rate)}
        <span className="text-xs font-normal text-muted-foreground">
          {" "}
          /{ratePeriodSuffix(rental.ratePeriod)}
        </span>
      </p>
    </Link>
  );
}

export default async function CustomerHomePage() {
  const customer = await requireCustomer();
  const [rentals, walletMethods, profile] = await Promise.all([
    container.rentals.listByCustomer(customer.id),
    container.wallet.listByCustomer(customer.id),
    container.customers.getById(customer.id), // p/ pré-preencher CPF/telefone
  ]);

  const current = rentals.filter((r) => !isClosed(r.status));
  const past = rentals.filter((r) => isClosed(r.status));

  const rentalCodeById = new Map(rentals.map((r) => [r.id, r.code]));

  // Everything billed/invoiced to this customer (read-through by asaasCustomerId).
  // Best-effort: a provider outage must never break the customer's home.
  let charges: AsaasChargeRef[] = [];
  let invoices: AsaasInvoiceRef[] = [];
  try {
    [charges, invoices] = await Promise.all([
      container.billing.listAsaasChargesForCustomer(customer.id),
      container.billing.listInvoicesForCustomer(customer.id),
    ]);
  } catch {
    // Asaas indisponível — segue sem as seções financeiras.
  }

  // Divulgação progressiva: cobrança/NF de uma locação só aparecem quando ela já
  // está ≥ "Aguardando caução". Avulsas (sem locação vinculada, ou de locação
  // não listada) seguem visíveis — são emitidas direto pelo staff.
  const financialByRentalId = new Map(
    rentals.map((r) => [r.id, rentalFinancialVisible(r.status)]),
  );
  const financialVisibleFor = (ref: string | null) =>
    !ref || financialByRentalId.get(ref) !== false;

  charges = charges.filter((c) => financialVisibleFor(c.externalReference));
  const openCharges = charges.filter((c) => {
    const s = mapAsaasStatus(c.status);
    return s === "PENDING" || s === "OVERDUE";
  });

  // O cliente só vê NFs AUTORIZADAS (nunca pendentes/agendadas nem canceladas).
  const authorizedInvoices = invoices.filter(
    (i) => i.status === "AUTHORIZED" && financialVisibleFor(i.externalReference),
  );

  return (
    <div className="space-y-8">
      <ChargesLiveRefresh />
      <InvoicesLiveRefresh />
      <div>
        <h1 className="text-2xl font-bold">Olá, {customer.name.split(" ")[0]}</h1>
        <p className="text-sm text-muted-foreground">
          Suas locações e pagamentos na Pista Livre.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Locação atual
        </h2>
        {current.length === 0 ? (
          <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
            Você não tem locações em andamento.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {current.map((r) => (
              <RentalCard key={r.id} rental={r} />
            ))}
          </div>
        )}
      </section>

      {/* Minha carteira — chaves pix (validadas) p/ receber reembolsos */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Minha carteira
        </h2>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Chaves pix</CardTitle>
          </CardHeader>
          <CardContent>
            <WalletMethodsManager
              methods={walletMethods}
              addAction={addWalletPixAction}
              setDefaultAction={setDefaultWalletMethodAction}
              removeAction={removeWalletMethodAction}
              previewAction={previewWalletPixAction}
              prefill={{
                CPF: profile.document,
                EMAIL: profile.email,
                PHONE: profile.phone,
              }}
            />
          </CardContent>
        </Card>
      </section>

      {/* Cobranças — tudo que é cobrado deste cliente, com pix pra pagar */}
      {charges.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Cobranças
          </h2>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {openCharges.length > 0
                  ? `${openCharges.length} em aberto`
                  : "Nenhuma cobrança em aberto"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border rounded-lg border">
                {charges.map((c) => {
                  const status = mapAsaasStatus(c.status);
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
                            {c.billingType && c.billingType !== "UNDEFINED"
                              ? paymentMethodLabel(c.billingType)
                              : "A definir"}
                            {c.dueDate
                              ? ` · vence ${formatCalendarDate(new Date(c.dueDate))}`
                              : ""}
                          </p>
                          {surcharge > 0 ? (
                            <p className="text-xs text-muted-foreground">
                              {formatCurrency(c.value)} +{" "}
                              {formatCurrency(surcharge)} de multa/juros
                            </p>
                          ) : null}
                        </div>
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
                              Abrir
                            </a>
                          </Button>
                        ) : null}
                      </div>
                      {c.pix ? <AsaasChargePix pix={c.pix} /> : null}
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        </section>
      ) : null}

      {/* Notas fiscais — só as AUTORIZADAS deste cliente */}
      {authorizedInvoices.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Notas fiscais
          </h2>
          <Card>
            <CardContent className="pt-6">
              <ul className="divide-y divide-border rounded-lg border">
                {authorizedInvoices.map((inv) => {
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
            </CardContent>
          </Card>
        </section>
      ) : null}

      {past.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">
            Histórico (somente leitura)
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {past.map((r) => (
              <RentalCard key={r.id} rental={r} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
