import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/atoms/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";
import { ExportStatementMenu } from "@/components/molecules/export-statement-menu";
import { SyncChargesButton } from "@/components/molecules/sync-charges-button";
import { StandaloneChargeDialog } from "@/components/organisms/standalone-charge-dialog";
import { StandaloneInvoiceDialog } from "@/components/organisms/standalone-invoice-dialog";
import { container } from "@/infra/container";
import { formatCurrency, formatCalendarDate } from "@/lib/format";
import { paymentPurposeLabel } from "@/lib/labels";
import type { AsaasTransaction } from "@/core/ports/payment-read.port";

export const dynamic = "force-dynamic";

const LIMITS = [10, 20, 30, 50, 100];
const DEFAULT_LIMIT = 20;

function buildQuery(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

export default async function FinanceiroPage({
  searchParams,
}: {
  searchParams: Promise<{
    inicio?: string;
    fim?: string;
    offset?: string;
    limit?: string;
  }>;
}) {
  const { inicio, fim, offset: offsetRaw, limit: limitRaw } = await searchParams;
  const offset = Math.max(0, Number(offsetRaw) || 0);
  const limit = LIMITS.includes(Number(limitRaw))
    ? Number(limitRaw)
    : DEFAULT_LIMIT;

  let balance: number | null = null;
  let items: AsaasTransaction[] = [];
  let hasMore = false;
  let failed = false;
  try {
    const [bal, statement] = await Promise.all([
      container.billing.getBalance(),
      container.billing.listTransactions({
        offset,
        limit,
        startDate: inicio || undefined,
        finishDate: fim || undefined,
      }),
    ]);
    balance = bal;
    items = statement.items;
    hasMore = statement.hasMore;
  } catch {
    failed = true;
  }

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
            Saldo e extrato da conta Asaas (ao vivo).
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
          <ExportStatementMenu inicio={inicio} fim={fim} />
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
              <p className="text-xl font-bold">
                {delinquencyRate.toFixed(1)}%
              </p>
              <p className="text-xs text-muted-foreground">
                vencido ÷ (vencido + a vencer)
              </p>
            </div>
          </div>
          {stats.overdueByPurpose.length > 0 ? (
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="text-muted-foreground">Vencido por finalidade:</span>
              {stats.overdueByPurpose.map((p) => (
                <span
                  key={p.purpose}
                  className="rounded-full border px-2 py-0.5"
                >
                  {paymentPurposeLabel(p.purpose)}: {formatCurrency(p.amount)}
                </span>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {failed ? (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">
              Não foi possível carregar o financeiro do Asaas agora. Tente
              novamente em instantes.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Saldo disponível</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-bold">
                {balance != null ? formatCurrency(balance) : "—"}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Extrato</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Filtro por período + tamanho da página (GET) */}
              <form className="flex flex-wrap items-end gap-3">
                <label className="space-y-1 text-sm">
                  <span className="text-xs text-muted-foreground">De</span>
                  <Input
                    type="date"
                    name="inicio"
                    defaultValue={inicio}
                    className="w-auto"
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="text-xs text-muted-foreground">Até</span>
                  <Input
                    type="date"
                    name="fim"
                    defaultValue={fim}
                    className="w-auto"
                  />
                </label>
                <div className="space-y-1 text-sm">
                  <span className="text-xs text-muted-foreground">Por página</span>
                  <Select name="limit" defaultValue={String(limit)}>
                    <SelectTrigger className="h-9 w-24">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LIMITS.map((n) => (
                        <SelectItem key={n} value={String(n)}>
                          {n}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button type="submit" variant="outline">
                  Filtrar
                </Button>
                {inicio || fim ? (
                  <Button asChild variant="ghost">
                    <Link href="/gestao/financeiro">Limpar</Link>
                  </Button>
                ) : null}
              </form>

              {items.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma movimentação no período.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Data</TableHead>
                        <TableHead>Descrição</TableHead>
                        <TableHead className="text-right">Valor</TableHead>
                        <TableHead className="text-right">Saldo</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {items.map((t) => (
                        <TableRow key={t.id}>
                          <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                            {t.date ? formatCalendarDate(new Date(t.date)) : "—"}
                          </TableCell>
                          <TableCell className="text-sm">
                            {t.description ?? "—"}
                          </TableCell>
                          <TableCell
                            className={`whitespace-nowrap text-right font-medium tabular-nums ${
                              t.value < 0
                                ? "text-destructive"
                                : "text-success-foreground"
                            }`}
                          >
                            {formatCurrency(t.value)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right text-sm text-muted-foreground tabular-nums">
                            {t.balance != null ? formatCurrency(t.balance) : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              {/* Paginação */}
              <div className="flex items-center justify-between">
                {offset === 0 ? (
                  <Button variant="outline" size="sm" disabled>
                    ← Anteriores
                  </Button>
                ) : (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={`/gestao/financeiro${buildQuery({
                        inicio,
                        fim,
                        limit: limit === DEFAULT_LIMIT ? undefined : limit,
                        offset: Math.max(0, offset - limit) || undefined,
                      })}`}
                    >
                      ← Anteriores
                    </Link>
                  </Button>
                )}
                <span className="text-xs text-muted-foreground">
                  {items.length > 0 ? `${offset + 1}–${offset + items.length}` : "—"}
                </span>
                {hasMore ? (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={`/gestao/financeiro${buildQuery({
                        inicio,
                        fim,
                        limit: limit === DEFAULT_LIMIT ? undefined : limit,
                        offset: offset + limit,
                      })}`}
                    >
                      Próximas →
                    </Link>
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" disabled>
                    Próximas →
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
