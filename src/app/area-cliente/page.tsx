import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { RentalStatusBadge } from "@/components/molecules/rental-status-badge";
import { ChargeCard } from "@/components/molecules/charge-card";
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
import { formatCurrency, formatCalendarDate } from "@/lib/format";
import { ratePeriodSuffix } from "@/lib/labels";
import {
  asaasChargeRow,
  manualChargeRow,
  sortChargeRows,
} from "@/lib/charge-view";
import { isManualPayment } from "@/core/payments/payment.entity";
import { ChargeAttachments } from "@/components/molecules/charge-attachments";
import { ReimbursementCard } from "@/components/molecules/reimbursement-card";
import { ReimbursementsLiveRefresh } from "@/components/molecules/reimbursements-live-refresh";
import { RequestReimbursementDialog } from "@/components/organisms/request-reimbursement-dialog";
import type {
  AsaasChargeRef,
  AsaasInvoiceRef,
} from "@/core/ports/payment-read.port";
import type { Rental } from "@/core/rentals/rental.entity";
import {
  rentalFinancialVisible,
  rentalOperationalVisible,
} from "@/core/rentals/rental.entity";

function isClosed(status: Rental["status"]): boolean {
  return (
    status === "RETURNED" || status === "CANCELLED" || status === "WITHDRAWN"
  );
}

function period(r: Rental): string {
  const start = formatCalendarDate(r.startDate);
  return r.endDate ? `${start} – ${formatCalendarDate(r.endDate)}` : `${start} · em aberto`;
}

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

  // Reembolsos: pedir daqui, sem ter que entrar na locação e rolar até o fim.
  // Elegíveis = locações já operacionais e não encerradas (a mesma regra da
  // tela da locação; o servidor revalida na action de qualquer forma).
  const reimbursableRentals = rentals
    .filter((r) => rentalOperationalVisible(r.status) && !isClosed(r.status))
    .map((r) => ({ id: r.id, code: r.code, status: r.status }));
  const reimbursements = await container.reimbursements.listByCustomer(
    customer.id,
  );
  const reimbursementDocs = await container.documents.listByOwnerIds(
    "REIMBURSEMENT",
    reimbursements.map((r) => r.id),
  );
  const docsByReimbursement = new Map<string, typeof reimbursementDocs>();
  for (const doc of reimbursementDocs) {
    const list = docsByReimbursement.get(doc.ownerId) ?? [];
    list.push(doc);
    docsByReimbursement.set(doc.ownerId, list);
  }
  const rejectedCount = reimbursements.filter(
    (r) => r.status === "REJECTED",
  ).length;
  // A home mostra os que PEDEM AÇÃO (recusado) ou ainda estão em análise antes
  // do histórico liquidado, e corta em 5 — a lista inteira fica na locação.
  const HOME_REIMBURSEMENTS = 5;
  const actionable = (status: string) =>
    status === "REJECTED" || status === "PENDING";
  const homeReimbursements = [...reimbursements].sort((a, b) => {
    const aa = actionable(a.status);
    const ba = actionable(b.status);
    if (aa !== ba) return aa ? -1 : 1;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
  const hiddenReimbursements =
    homeReimbursements.length - HOME_REIMBURSEMENTS;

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

  // NOSSAS cobranças do cliente. As manuais (pix direto para a locadora) viram
  // linha própria — o Asaas não as conhece — e aparecem mesmo com o provedor
  // fora do ar; as do gateway dão o id por trás do read-through, que é o que
  // permite mostrar os anexos (comprovante/recibo). Tudo só leitura aqui.
  const localCharges = await container.billing.listChargesForCustomer(
    customer.id,
  );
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
    ...charges
      .filter((c) => financialVisibleFor(c.externalReference))
      .map((c) =>
        asaasChargeRow(
          c,
          c.externalReference ? rentalCodeById.get(c.externalReference) : null,
          localByExternalId.get(c.id),
        ),
      ),
    ...localCharges
      .filter((c) => isManualPayment(c) && financialVisibleFor(c.rentalId))
      .map((c) =>
        manualChargeRow(c, c.rentalId ? rentalCodeById.get(c.rentalId) : null),
      ),
  ]);
  const openCharges = chargeRows.filter((r) => r.open);

  // O cliente só vê NFs AUTORIZADAS (nunca pendentes/agendadas nem canceladas).
  const authorizedInvoices = invoices.filter(
    (i) => i.status === "AUTHORIZED" && financialVisibleFor(i.externalReference),
  );

  return (
    <div className="space-y-8">
      <ChargesLiveRefresh />
      <InvoicesLiveRefresh />
      <ReimbursementsLiveRefresh />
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

      {/* Reembolsos — pedir e acompanhar sem entrar na locação */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Reembolsos
        </h2>
        <Card>
          <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">
              {rejectedCount > 0
                ? `${rejectedCount} pedido${rejectedCount === 1 ? "" : "s"} recusado${rejectedCount === 1 ? "" : "s"}`
                : "Pedidos de reembolso"}
            </CardTitle>
            {reimbursableRentals.length > 0 ? (
              <RequestReimbursementDialog
                rentals={reimbursableRentals}
                walletMethods={walletMethods}
                triggerVariant="default"
              />
            ) : null}
          </CardHeader>
          <CardContent>
            {reimbursements.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {reimbursableRentals.length > 0
                  ? "Pagou algo do veículo do seu bolso? Peça o reembolso aqui."
                  : "Nenhum pedido de reembolso."}
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border">
                {homeReimbursements.slice(0, HOME_REIMBURSEMENTS).map((r) => (
                  <ReimbursementCard
                    key={r.id}
                    request={r}
                    documents={docsByReimbursement.get(r.id) ?? []}
                    meta={r.rentalId ? rentalCodeById.get(r.rentalId) : null}
                    action={
                      // Recusado é o único estado que pede ação do cliente:
                      // corrigir o que faltou e reenviar, já preenchido.
                      r.status === "REJECTED" &&
                      r.rentalId &&
                      reimbursableRentals.some((x) => x.id === r.rentalId) ? (
                        <RequestReimbursementDialog
                          rentalId={r.rentalId}
                          walletMethods={walletMethods}
                          maintenanceId={r.maintenanceId ?? undefined}
                          fixedAmount={
                            r.maintenanceId ? r.amount : undefined
                          }
                          defaultReason={r.reason}
                          triggerLabel="Pedir de novo"
                        />
                      ) : null
                    }
                  />
                ))}
              </ul>
            )}
            {hiddenReimbursements > 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">
                E mais {hiddenReimbursements} pedido
                {hiddenReimbursements === 1 ? "" : "s"} — a lista completa fica
                na página da locação.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </section>

      {/* Cobranças — tudo que é cobrado deste cliente, com pix pra pagar */}
      {chargeRows.length > 0 ? (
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
