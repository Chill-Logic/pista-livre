import Link from "next/link";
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
import { ExportStatementDialog } from "@/components/organisms/export-statement-dialog";
import { SyncChargesButton } from "@/components/molecules/sync-charges-button";
import { StandaloneChargeDialog } from "@/components/organisms/standalone-charge-dialog";
import { StandaloneInvoiceDialog } from "@/components/organisms/standalone-invoice-dialog";
import { container } from "@/infra/container";
import { formatCurrency, formatCalendarDate } from "@/lib/format";
import { paymentPurposeLabel } from "@/lib/labels";
import { mergeStatements } from "@/lib/statement";
import type { AsaasTransaction } from "@/core/ports/payment-read.port";
import type { BankTransaction } from "@/core/ports/bank-read.port";

export const dynamic = "force-dynamic";

/** YYYY-MM-DD (server runs UTC). */
function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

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

  // Asaas (read-through). Cap at 100/req (Asaas max page); truncation is flagged.
  let asaasBalance: number | null = null;
  let asaasItems: AsaasTransaction[] = [];
  let asaasTruncated = false;
  let asaasFailed = false;
  try {
    const [bal, statement] = await Promise.all([
      container.billing.getBalance(),
      container.billing.listTransactions({
        offset: 0,
        limit: 100,
        startDate: start,
        finishDate: end,
      }),
    ]);
    asaasBalance = bal;
    asaasItems = statement.items;
    asaasTruncated = statement.hasMore;
  } catch {
    asaasFailed = true;
  }

  // Inter (read-through). Independent of Asaas: null/empty when not configured.
  let interBalance: number | null = null;
  let interItems: BankTransaction[] = [];
  try {
    const [bal, statement] = await Promise.all([
      container.bankReader.getBalance(),
      container.bankReader.getStatement({ start, end }),
    ]);
    interBalance = bal?.available ?? null;
    interItems = statement.items;
  } catch {
    interBalance = null;
    interItems = [];
  }

  const totalBalance =
    asaasBalance == null && interBalance == null
      ? null
      : (asaasBalance ?? 0) + (interBalance ?? 0);

  // Company (to tag transfers between our own accounts).
  const company = await container.company.getCurrent();

  // Merge both statements into one feed, newest first (internals tagged).
  const rows = mergeStatements(asaasItems, interItems, company);

  // Clientes + locações p/ os diálogos de emitir cobrança/NF (cliente por busca,
  // locação opcional). Cobre todos com locação + os primeiros 100 clientes.
  const [custPage, allRentals] = await Promise.all([
    container.customers.list({ page: 1, pageSize: 100 }),
    container.rentals.listAllRentals(),
  ]);
  const custMap = new Map<string, string>();
  for (const c of custPage.items) custMap.set(c.id, c.name);
  const rentalsByCustomer: Record<string, { id: string; code: string }[]> = {};
  for (const r of allRentals) {
    custMap.set(r.customer.id, r.customer.name);
    (rentalsByCustomer[r.customer.id] ??= []).push({ id: r.id, code: r.code });
  }
  const customers = [...custMap.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Inadimplência é dado LOCAL (nossos Payment) — independe do Asaas.
  const stats = await container.billing.getDelinquencyStats();
  const overdueTotal = stats.overdue.amount + stats.pending.amount;
  const delinquencyRate =
    overdueTotal > 0 ? (stats.overdue.amount / overdueTotal) * 100 : 0;

  return (
    <div className="space-y-6">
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
          <StandaloneInvoiceDialog
            customers={customers}
            rentalsByCustomer={rentalsByCustomer}
          />
          <ExportStatementDialog inicio={start} fim={end} />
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
        </CardContent>
      </Card>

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

      {/* Extrato consolidado (Asaas + Inter) */}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            Extrato consolidado
            <Badge variant="neutral">Asaas</Badge>
            <Badge variant="neutral">Inter</Badge>
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Visão gerencial de caixa (não contábil). Transferências entre as
            contas da empresa aparecem marcadas como{" "}
            <strong>internas</strong>. Para a contabilidade, envie o extrato{" "}
            <strong>por conta</strong> (botões de exportar acima).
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

          {asaasFailed ? (
            <p className="text-sm text-destructive">
              Não foi possível carregar o extrato do Asaas agora — mostrando só o
              Inter (se disponível).
            </p>
          ) : null}
          {asaasTruncated ? (
            <p className="text-xs text-muted-foreground">
              Muitas movimentações no Asaas neste período — mostrando as 100 mais
              recentes. Refine o período para ver o restante.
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
                    <TableRow key={t.key}>
                      <TableCell>
                        <Badge variant="neutral">{t.source}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {t.date ? formatCalendarDate(new Date(t.date)) : "—"}
                      </TableCell>
                      <TableCell className="text-sm">
                        <span className="flex flex-wrap items-center gap-1.5">
                          {t.description}
                          {t.internal ? (
                            <Badge variant="neutral">interna</Badge>
                          ) : null}
                        </span>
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
