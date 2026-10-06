import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import Link from "next/link";
import { Badge } from "@/components/atoms/badge";
import { Button } from "@/components/atoms/button";
import {
  DebtFormDialog,
  type LenderOption,
} from "@/components/organisms/debt-form-dialog";
import { DebtPaymentDialog } from "@/components/organisms/debt-payment-dialog";
import type { CustomerOption } from "@/components/molecules/customer-combobox";
import {
  lendersLabel,
  type DebtWithBalance,
  type DebtsSummary,
} from "@/core/debts/debt.entity";
import { formatCurrency, formatCalendarDate } from "@/lib/format";
import { debtLenderTypeLabel } from "@/lib/labels";

/** "1.5" → "1,5": o % também fala português. */
function formatPercent(value: number): string {
  return String(value).replace(".", ",");
}

/**
 * Débitos da empresa: quanto a Pista Livre já pegou emprestado, com quem, quando,
 * quanto já devolveu e quanto ainda falta. É o espelho da inadimplência (lá o
 * cliente nos deve; aqui nós devemos) e vive só no nosso banco.
 */
export function CompanyDebtsCard({
  debts,
  summary,
  customers,
  suppliers,
  staff,
  debtDocCount,
  paymentDocCount,
  attachmentCategories,
  debtAttachmentCategories,
}: {
  debts: DebtWithBalance[];
  summary: DebtsSummary;
  customers: CustomerOption[];
  suppliers: LenderOption[];
  staff: LenderOption[];
  /** Quantos anexos cada dívida tem (DEBT), por id — só o número na lista. */
  debtDocCount: Record<string, number>;
  /** Quantos anexos os pagamentos de cada dívida somam, por id da dívida. */
  paymentDocCount: Record<string, number>;
  /** Espécies de anexo do pagamento (o diálogo de pagar sobe comprovante). */
  attachmentCategories: { id: string; name: string }[];
  /** Espécies de anexo do empréstimo (o diálogo de registrar sobe contrato). */
  debtAttachmentCategories: { id: string; name: string }[];
}) {
  const today = new Date();
  // Em aberto primeiro (é o que pede ação); dentro de cada grupo, do mais
  // recente para o mais antigo (a lista já vem assim do repositório).
  const ordered = [...debts].sort(
    (a, b) => Number(a.balance.settled) - Number(b.balance.settled),
  );
  // Dívidas com juros ao mês ainda em aberto: o total mostrado é o de hoje e
  // sobe sozinho amanhã — a tela precisa dizer isso.
  const growing = debts.filter(
    (d) => !d.balance.settled && d.interestPeriod === "MONTHLY" && d.interestPercent,
  ).length;

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Débitos da empresa</CardTitle>
          <p className="text-xs text-muted-foreground">
            Empréstimos que a Pista Livre tomou — de clientes, fornecedores ou da
            equipe. Nada aqui é emitido no Asaas.
          </p>
        </div>
        <DebtFormDialog
          customers={customers}
          suppliers={suppliers}
          staff={staff}
          categories={debtAttachmentCategories}
        />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Já pegamos emprestado</p>
            <p className="text-xl font-bold">{formatCurrency(summary.borrowed)}</p>
            <p className="text-xs text-muted-foreground">
              {summary.count} empréstimo(s)
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Total a devolver</p>
            <p className="text-xl font-bold">{formatCurrency(summary.total)}</p>
            <p className="text-xs text-muted-foreground">
              {summary.interest > 0
                ? `${formatCurrency(summary.interest)} de juros${growing > 0 ? " · hoje" : ""}`
                : "sem juros"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Já devolvido</p>
            <p className="text-xl font-bold">{formatCurrency(summary.paid)}</p>
            <p className="text-xs text-muted-foreground">
              {summary.count - summary.openCount} quitado(s)
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Saldo devedor</p>
            <p className="text-xl font-bold text-destructive">
              {formatCurrency(summary.outstanding)}
            </p>
            <p className="text-xs text-muted-foreground">
              {summary.overdueCount > 0
                ? `${summary.overdueCount} vencido(s) · ${formatCurrency(summary.overdueAmount)}`
                : `${summary.openCount} em aberto`}
            </p>
          </div>
        </div>

        {growing > 0 ? (
          <p className="text-xs text-muted-foreground">
            {growing} dívida(s) com juros ao mês em aberto — os valores são os de
            hoje e sobem a cada mês até a quitação.
          </p>
        ) : null}

        {ordered.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum empréstimo registrado.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-md border">
            {ordered.map((debt) => {
              const b = debt.balance;
              const overdue =
                !b.settled && debt.dueDate != null && debt.dueDate < today;
              const progress =
                b.total > 0 ? Math.min((b.paid / b.total) * 100, 100) : 0;

              return (
                <li key={debt.id} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        <Link
                          href={`/gestao/financeiro/debitos/${debt.id}`}
                          className="truncate hover:text-primary"
                        >
                          {lendersLabel(debt.lenders)}
                        </Link>
                        {/* Um selo por TIPO presente (um casal de clientes vira
                            um selo só, não dois iguais). */}
                        {[...new Set(debt.lenders.map((l) => l.type))].map((t) => (
                          <Badge key={t} variant="neutral">
                            {debtLenderTypeLabel(t)}
                          </Badge>
                        ))}
                        {b.settled ? (
                          <Badge variant="success">Quitado</Badge>
                        ) : overdue ? (
                          <Badge variant="destructive">Vencido</Badge>
                        ) : (
                          <Badge variant="warning">Em aberto</Badge>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatCurrency(b.principal)} em{" "}
                        {formatCalendarDate(debt.borrowedAt)}
                        {debt.interestPercent
                          ? debt.interestPeriod === "MONTHLY"
                            ? ` · juros ${formatPercent(debt.interestPercent)}% ao mês (${formatCurrency(b.interest)} em ${formatPercent(Number(b.months!.toFixed(1)))} mês(es)${b.settled ? ", congelado na quitação" : ""})`
                            : ` · juros ${formatPercent(debt.interestPercent)}% (${formatCurrency(b.interest)})`
                          : " · sem juros"}
                        {` · total ${formatCurrency(b.total)}`}
                        {debt.dueDate
                          ? ` · quitar até ${formatCalendarDate(debt.dueDate)}`
                          : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {debt.payments.length} pagamento(s) ·{" "}
                        {formatCurrency(b.paid)} devolvido(s)
                        {debtDocCount[debt.id] || paymentDocCount[debt.id]
                          ? ` · ${(debtDocCount[debt.id] ?? 0) + (paymentDocCount[debt.id] ?? 0)} anexo(s)`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-start gap-2">
                      <div className="text-right">
                        <p className="text-xs text-muted-foreground">
                          {b.settled ? "Pago" : "Falta"}
                        </p>
                        <p
                          className={`font-medium tabular-nums ${
                            b.settled ? "" : "text-destructive"
                          }`}
                        >
                          {formatCurrency(b.settled ? b.paid : b.outstanding)}
                        </p>
                      </div>
                      {/* Ações rápidas; o resto (editar, excluir, anexos,
                          pagamento a pagamento) mora na tela da dívida. */}
                      <div className="flex items-center gap-1">
                        {b.settled ? null : (
                          <DebtPaymentDialog
                            debtId={debt.id}
                            lenderName={lendersLabel(debt.lenders)}
                            outstanding={b.outstanding}
                            categories={attachmentCategories}
                          />
                        )}
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/gestao/financeiro/debitos/${debt.id}`}>
                            Abrir
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Quanto do total já voltou para o credor */}
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
                    role="presentation"
                  >
                    <div
                      className={`h-full rounded-full ${
                        b.settled ? "bg-success" : "bg-primary"
                      }`}
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
