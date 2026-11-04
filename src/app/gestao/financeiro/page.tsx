import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import { Input } from "@/components/atoms/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";
import { SyncChargesButton } from "@/components/molecules/sync-charges-button";
import { ReimbursementSyncButton } from "@/components/molecules/reimbursement-sync-button";
import { StandaloneChargeDialog } from "@/components/organisms/standalone-charge-dialog";
import { StandaloneInvoiceDialog } from "@/components/organisms/standalone-invoice-dialog";
import { ManualPaymentDialog } from "@/components/organisms/manual-payment-dialog";
import type { RentalOption } from "@/components/molecules/rental-status-badge";
import { TransferDialog } from "@/components/organisms/transfer-dialog";
import { PollingRefresh } from "@/components/molecules/polling-refresh";
import { ChargesToCollectCard } from "@/components/organisms/charges-to-collect-card";
import { CompanyDebtsCard } from "@/components/organisms/company-debts-card";
import { FinanceLiveRefresh } from "@/components/molecules/finance-live-refresh";
import { container } from "@/infra/container";
import { formatCurrency, formatCalendarDate, formatDateTime } from "@/lib/format";
import { paymentPurposeLabel, pixKeyTypeLabel } from "@/lib/labels";
import { debtVehicleOptions } from "@/lib/debt-view";
import { transferSourceLabel } from "@/core/transfers/transfer.entity";
import { syncTransferAction } from "./actions";
import type { TransferStatus } from "@/core/transfers/transfer.entity";

export const dynamic = "force-dynamic";

/** YYYY-MM-DD (server runs UTC). */
function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const TRANSFER_STATUS: Record<
  TransferStatus,
  { label: string; variant: "success" | "neutral" | "destructive" }
> = {
  DONE: { label: "Pago", variant: "success" },
  PROCESSING: { label: "Processando", variant: "neutral" },
  FAILED: { label: "Falhou", variant: "destructive" },
};

export default async function FinanceiroPage({
  searchParams,
}: {
  searchParams: Promise<{ inicio?: string; fim?: string }>;
}) {
  const { inicio, fim } = await searchParams;
  const today = new Date();
  // Same range applied to both banks so the merged feed is coherent.
  const start = inicio || isoDate(new Date(today.getTime() - 30 * 86400000));
  const end = fim || isoDate(today);

  // Saldos (read-through). Cada banco independe do outro.
  const [asaasBalance, interBalance] = await Promise.all([
    container.billing.getBalance().catch(() => null),
    container.bankReader
      .getBalance()
      .then((bal) => bal?.available ?? null)
      .catch(() => null),
  ]);

  const totalBalance =
    asaasBalance == null && interBalance == null
      ? null
      : (asaasBalance ?? 0) + (interBalance ?? 0);

  // As MESMAS linhas da tela "Exportar extrato" (StatementService): extrato
  // completo do Inter com quem pagou/recebeu, as nossas descrições, as marcas
  // de transferência interna e a sugestão dos pix que nós emitimos. Antes esta
  // tela lia o extrato cru e mostrava só "Pix recebido".
  const [asaasView, interView] = await Promise.all([
    container.statements.load("ASAAS", { start, end }),
    container.statements.load("INTER", { start, end }),
  ]);
  const rows = [
    ...asaasView.lines.map((l) => ({ ...l, source: "Asaas" as const })),
    ...interView.lines.map((l) => ({ ...l, source: "Inter" as const })),
  ].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

  // Clientes + locações p/ os diálogos de emitir cobrança/NF (cliente por busca,
  // locação opcional). Cobre todos com locação + os primeiros 100 clientes.
  const [custPage, allRentals, paymentCategories] = await Promise.all([
    container.customers.list({ page: 1, pageSize: 100 }),
    container.rentals.listAllRentals(),
    // Espécies de anexo da cobrança (comprovante/recibo/NF).
    container.documentCategories.listForOwner("PAYMENT"),
  ]);
  const custMap = new Map<string, string>();
  for (const c of custPage.items) custMap.set(c.id, c.name);
  const rentalsByCustomer: Record<string, RentalOption[]> = {};
  for (const r of allRentals) {
    custMap.set(r.customer.id, r.customer.name);
    (rentalsByCustomer[r.customer.id] ??= []).push({
      id: r.id,
      code: r.code,
      status: r.status,
    });
  }
  const customers = [...custMap.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Débitos da empresa (empréstimos tomados) + quem pode ter emprestado. Dado
  // 100% local — nenhum provedor é consultado aqui.
  const [{ debts, summary: debtsSummary }, supplierList, staffList, fleet] =
    await Promise.all([
      container.debts.listWithSummary(),
      container.suppliers.list(),
      container.users.list(),
      container.vehicles.listAll(),
    ]);
  const supplierOptions = supplierList.map((s) => ({ id: s.id, name: s.name }));
  const staffOptions = staffList.map((u) => ({ id: u.id, name: u.name }));

  // A lista mostra só QUANTOS anexos existem (o conteúdo é da tela da dívida):
  // duas queries agregadas, não N por item.
  const debtPaymentIds = debts.flatMap((d) => d.payments.map((p) => p.id));
  const [debtPaymentDocs, debtDocs, debtPaymentCategories, debtCategories] =
    await Promise.all([
      container.documents.listByOwnerIds("DEBT_PAYMENT", debtPaymentIds),
      container.documents.listByOwnerIds(
        "DEBT",
        debts.map((d) => d.id),
      ),
      container.documentCategories.listForOwner("DEBT_PAYMENT"),
      container.documentCategories.listForOwner("DEBT"),
    ]);
  const debtDocCount: Record<string, number> = {};
  for (const doc of debtDocs) {
    debtDocCount[doc.ownerId] = (debtDocCount[doc.ownerId] ?? 0) + 1;
  }
  // Anexo de pagamento conta para a DÍVIDA dele (é o número que a linha mostra).
  const debtOfPayment = new Map(
    debts.flatMap((d) => d.payments.map((p) => [p.id, d.id] as const)),
  );
  const paymentDocCount: Record<string, number> = {};
  for (const doc of debtPaymentDocs) {
    const debtId = debtOfPayment.get(doc.ownerId);
    if (debtId) paymentDocCount[debtId] = (paymentDocCount[debtId] ?? 0) + 1;
  }

  // Auto-liquida os pix ainda processando (readback) — sem depender do webhook.
  await container.transfers.reconcilePending();

  // Transferências emitidas + livro de destinos + reembolsos (aberto + histórico).
  const [emittedTransfers, destinations, allReimbursements] = await Promise.all([
    container.transfers.listAll(),
    container.transfers.recentDestinations(),
    container.reimbursements.listAll(),
  ]);
  const openReimbursementOptions = allReimbursements
    .filter((r) => r.status === "PENDING")
    .map((r) => ({
      id: r.id,
      customerName: r.customerName ?? "Cliente",
      amount: r.amount,
      ownerName: r.pixOwnerName,
    }));


  // Inadimplência é dado LOCAL (nossos Payment) — independe do Asaas. A fila do
  // recebimento vem da mesma fonte local: o que vence hoje ou já venceu e
  // ainda não foi recebido.
  const [stats, toCollect] = await Promise.all([
    container.billing.getDelinquencyStats(),
    container.billing.listChargesToCollect(),
  ]);
  const overdueTotal = stats.overdue.amount + stats.pending.amount;
  const delinquencyRate =
    overdueTotal > 0 ? (stats.overdue.amount / overdueTotal) * 100 : 0;

  const hasProcessingTransfers = emittedTransfers.some(
    (t) => t.status === "PROCESSING",
  );

  return (
    <div className="space-y-6">
      <FinanceLiveRefresh />
      <PollingRefresh active={hasProcessingTransfers} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Financeiro</h1>
          <p className="text-sm text-muted-foreground">
            Saldos consolidados (Asaas + Inter) e extrato ao vivo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StandaloneChargeDialog
            customers={customers}
            rentalsByCustomer={rentalsByCustomer}
          />
          <ManualPaymentDialog
            customers={customers}
            rentalsByCustomer={rentalsByCustomer}
            categories={paymentCategories}
          />
          <TransferDialog
            customers={customers}
            destinations={destinations}
            openReimbursements={openReimbursementOptions}
          />
          <StandaloneInvoiceDialog
            customers={customers}
            rentalsByCustomer={rentalsByCustomer}
          />
          <Button asChild variant="outline">
            <Link href={`/gestao/financeiro/extrato?inicio=${start}&fim=${end}`}>
              <FileSpreadsheet className="mr-1 h-4 w-4" /> Exportar extrato
            </Link>
          </Button>
        </div>
      </div>

      {/* Inadimplência — dado local (nossas cobranças) */}
      <Card>
        <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Inadimplência</CardTitle>
          <SyncChargesButton />
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Vencidas em aberto</p>
              <p className="text-xl font-bold text-destructive">
                {formatCurrency(stats.overdue.amount)}
              </p>
              <p className="text-xs text-muted-foreground">
                {stats.overdue.count} cobrança(s)
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">A vencer</p>
              <p className="text-xl font-bold">
                {formatCurrency(stats.pending.amount)}
              </p>
              <p className="text-xs text-muted-foreground">
                {stats.pending.count} cobrança(s)
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Pagas em atraso</p>
              <p className="text-xl font-bold">{stats.paid.lateCount}</p>
              <p className="text-xs text-muted-foreground">
                de {stats.paid.count} · média {stats.paid.avgDaysLate} dia(s)
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Taxa de inadimplência
              </p>
              <p className="text-xl font-bold">{delinquencyRate.toFixed(1)}%</p>
              <p className="text-xs text-muted-foreground">
                vencido ÷ (vencido + a vencer)
              </p>
            </div>
          </div>
          {stats.overdueByPurpose.length > 0 ? (
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="text-muted-foreground">
                Vencido por finalidade:
              </span>
              {stats.overdueByPurpose.map((p) => (
                <span key={p.purpose} className="rounded-full border px-2 py-0.5">
                  {paymentPurposeLabel(p.purpose)}: {formatCurrency(p.amount)}
                </span>
              ))}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            {/* Quem está inadimplente agora */}
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                Inadimplentes agora
              </p>
              {stats.delinquentCustomers.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Ninguém em atraso. 🎉
                </p>
              ) : (
                <ul className="divide-y divide-border rounded-md border">
                  {stats.delinquentCustomers.map((c) => (
                    <li
                      key={c.customerId}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm"
                    >
                      <span className="truncate">{c.name}</span>
                      <span className="whitespace-nowrap font-medium text-destructive tabular-nums">
                        {formatCurrency(c.amount)}
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          ({c.count})
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Top 5 que mais atrasam (histórico) */}
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                Top 5 que mais atrasam
              </p>
              {stats.topLatePayers.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Ninguém com histórico de atraso ainda.
                </p>
              ) : (
                <ul className="divide-y divide-border rounded-md border">
                  {stats.topLatePayers.map((c) => (
                    <li
                      key={c.customerId}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm"
                    >
                      <span className="truncate">{c.name}</span>
                      <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                        {c.lateCount}x · ~{c.avgDaysLate} dia(s)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* O que vence hoje ou já venceu e segue em aberto — a fila de recebimento */}
      <ChargesToCollectCard charges={toCollect} />

      {/* Saldos consolidados (Asaas + Inter) com total */}
      <Card>
        <CardHeader>
          <CardTitle>Saldos</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:border-r sm:pr-4">
              <p className="text-xs text-muted-foreground">Total consolidado</p>
              <p className="text-3xl font-bold">
                {totalBalance != null ? formatCurrency(totalBalance) : "—"}
              </p>
            </div>
            <div>
              <Badge variant="neutral">Asaas</Badge>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                {asaasBalance != null ? formatCurrency(asaasBalance) : "—"}
              </p>
            </div>
            <div>
              <Badge variant="neutral">Banco Inter</Badge>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                {interBalance != null ? formatCurrency(interBalance) : "—"}
              </p>
              {interBalance == null ? (
                <p className="text-xs text-muted-foreground">
                  Indisponível (confira em Empresa → Integrações).
                </p>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Débitos da empresa — o espelho da inadimplência: aqui nós devemos */}
      <CompanyDebtsCard
        debts={debts}
        summary={debtsSummary}
        customers={customers}
        suppliers={supplierOptions}
        staff={staffOptions}
        vehicles={debtVehicleOptions(fleet)}
        debtDocCount={debtDocCount}
        paymentDocCount={paymentDocCount}
        attachmentCategories={debtPaymentCategories}
        debtAttachmentCategories={debtCategories}
      />

      {/* Transferências emitidas pela plataforma (pix-out) */}
      {emittedTransfers.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Transferências emitidas
              <Badge variant="neutral">pix enviado</Badge>
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Pix que saíram pelo sistema.
            </p>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>De</TableHead>
                    <TableHead>Destino</TableHead>
                    <TableHead>Descrição</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {emittedTransfers.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {formatDateTime(t.createdAt)}
                      </TableCell>
                      <TableCell className="text-sm">
                        {transferSourceLabel(t.sourceAccount)}
                      </TableCell>
                      <TableCell className="text-sm">
                        {t.pixOwnerName ?? t.pixKey}
                        <span className="block text-xs text-muted-foreground">
                          {pixKeyTypeLabel(t.pixKeyType)}
                          {t.customerName ? ` · ${t.customerName}` : ""}
                        </span>
                      </TableCell>
                      <TableCell className="text-sm">{t.description}</TableCell>
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums text-destructive">
                        {formatCurrency(-t.amount)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <Badge variant={TRANSFER_STATUS[t.status].variant}>
                            {TRANSFER_STATUS[t.status].label}
                          </Badge>
                          {t.status === "PROCESSING" && t.externalTransferId ? (
                            <ReimbursementSyncButton
                              id={t.id}
                              action={syncTransferAction}
                            />
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Extrato consolidado (Asaas + Inter) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            Extrato consolidado
            <Badge variant="neutral">Asaas</Badge>
            <Badge variant="neutral">Inter</Badge>
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Visão gerencial de caixa (não contábil) — os mesmos lançamentos de{" "}
            <strong>Exportar extrato</strong>, com as descrições e as
            transferências internas marcadas lá. Para a contabilidade, envie o extrato{" "}
            <strong>por conta</strong> — em{" "}
            <strong>Exportar extrato</strong> dá para descrever cada lançamento
            antes de gerar a planilha.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Filtro por período (GET) — aplicado aos dois bancos */}
          <form className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-sm">
              <span className="text-xs text-muted-foreground">De</span>
              <Input
                type="date"
                name="inicio"
                defaultValue={start}
                className="w-auto"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-xs text-muted-foreground">Até</span>
              <Input
                type="date"
                name="fim"
                defaultValue={end}
                className="w-auto"
              />
            </label>
            <Button type="submit" variant="outline">
              Filtrar
            </Button>
            {inicio || fim ? (
              <Button asChild variant="ghost">
                <Link href="/gestao/financeiro">Últimos 30 dias</Link>
              </Button>
            ) : null}
          </form>

          {[asaasView, interView]
            .filter((v) => v.error)
            .map((v) => (
              <p key={v.source} className="text-sm text-destructive">
                Não foi possível carregar o extrato do{" "}
                {v.source === "ASAAS" ? "Asaas" : "Inter"} agora: {v.error}
              </p>
            ))}
          {asaasView.truncated ? (
            <p className="text-xs text-muted-foreground">
              Muitas movimentações no Asaas neste período — a lista parou no teto
              de 5.000. Refine o período para ver o restante.
            </p>
          ) : null}

          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhuma movimentação no período.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Origem</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead>Descrição</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((t) => (
                    <TableRow key={`${t.source}-${t.key}`}>
                      <TableCell>
                        <Badge variant="neutral">{t.source}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {t.date ? formatCalendarDate(new Date(t.date)) : "—"}
                      </TableCell>
                      <TableCell className="text-sm">
                        <span className="flex flex-wrap items-center gap-1.5">
                          {t.note ?? t.suggestion ?? t.originalDescription}
                          {t.internal ? (
                            <Badge variant="neutral">interna</Badge>
                          ) : t.internalSuggested ? (
                            <Badge variant="outline" title="Parece transferência entre as nossas contas — marque em Exportar extrato">
                              interna?
                            </Badge>
                          ) : null}
                        </span>
                        {t.note || t.suggestion ? (
                          <span className="block text-xs text-muted-foreground">
                            {t.originalDescription}
                          </span>
                        ) : null}
                        {t.counterparty ? (
                          <span className="block text-xs text-muted-foreground">
                            {t.counterparty}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell
                        className={`whitespace-nowrap text-right font-medium tabular-nums ${
                          t.internal
                            ? "text-muted-foreground"
                            : t.amount < 0
                              ? "text-destructive"
                              : "text-success-foreground"
                        }`}
                      >
                        {formatCurrency(t.amount)}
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
