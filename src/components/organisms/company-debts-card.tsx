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
  type VehicleOption,
} from "@/components/organisms/debt-form-dialog";
import { DebtPaymentDialog } from "@/components/organisms/debt-payment-dialog";
import type { CustomerOption } from "@/components/molecules/customer-combobox";
import {
  debtInstallments,
  isRecurringInterest,
  lendersLabel,
  nextDueDate,
  type DebtWithBalance,
  type DebtsSummary,
} from "@/core/debts/debt.entity";
import { formatCurrency, formatCalendarDate } from "@/lib/format";
import { debtKindLabel, debtLenderTypeLabel } from "@/lib/labels";
import {
  debtInterestLabel,
  lowerFirst,
  openInstallments,
} from "@/lib/debt-view";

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
  vehicles,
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
  /** Frota, para atribuir a dívida a um veículo. */
  vehicles: VehicleOption[];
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
  const vehicleLabel = new Map(vehicles.map((v) => [v.id, v.label]));
  // Em aberto primeiro (é o que pede ação); dentro de cada grupo, do mais
  // recente para o mais antigo (a lista já vem assim do repositório).
  const ordered = [...debts].sort(
    (a, b) => Number(a.balance.settled) - Number(b.balance.settled),
  );
  // Dívidas com juros ao mês ainda em aberto: o total mostrado é o de hoje e
  // sobe sozinho amanhã — a tela precisa dizer isso.
  const growing = debts.filter(
    (d) => !d.balance.settled && isRecurringInterest(d),
  ).length;

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Débitos da empresa</CardTitle>
          <p className="text-xs text-muted-foreground">
            Dívidas que a Pista Livre tomou — empréstimo de cliente, fornecedor
            ou da equipe e financiamento de veículo. Nada aqui é emitido no
            Asaas.
          </p>
        </div>
        <DebtFormDialog
          customers={customers}
          suppliers={suppliers}
          staff={staff}
          vehicles={vehicles}
          categories={debtAttachmentCategories}
        />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <p className="text-xs text-muted-foreground">Já pegamos emprestado</p>
            <p className="text-xl font-bold">{formatCurrency(summary.borrowed)}</p>
            <p className="text-xs text-muted-foreground">
              {summary.count} dívida(s)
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
            {growing} dívida(s) com juros correndo — os valores são os de hoje e
            sobem até a quitação.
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
              // Parcelado: o que vence é a PRÓXIMA parcela em aberto.
              const due = nextDueDate(debt, b, today);
              const overdue = !b.settled && due != null && due < today;
              const parcels = debtInstallments(debt, b, today);
              const progress =
                b.total > 0 ? Math.min((b.paid / b.total) * 100, 100) : 0;

              return (
                <li key={debt.id} className="space-y-2 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      {/* <span>, não <p>: Badge é <div>, e <div> dentro de <p>
                          é HTML inválido (quebra a hidratação). */}
                      <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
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
                        {/* Natureza só aparece quando não é o caso comum —
                            um selo "Empréstimo" em toda linha seria ruído. */}
                        {debt.kind !== "LOAN" ? (
                          <Badge variant="neutral">
                            {debtKindLabel(debt.kind)}
                          </Badge>
                        ) : null}
                        {/* Financiamento que não pesa na projeção: provável
                            esquecimento, e um custo esquecido infla o lucro. */}
                        {debt.kind === "FINANCING" && !debt.countsAsCost ? (
                          <Badge variant="warning">Fora do custo</Badge>
                        ) : null}
                        {b.settled ? (
                          <Badge variant="success">Quitado</Badge>
                        ) : overdue ? (
                          <Badge variant="destructive">Vencido</Badge>
                        ) : (
                          <Badge variant="warning">Em aberto</Badge>
                        )}
                      </span>
                      <p className="text-xs text-muted-foreground">
                        {debt.vehicleId
                          ? `${vehicleLabel.get(debt.vehicleId) ?? "Veículo"} · `
                          : ""}
                        {formatCurrency(b.principal)} em{" "}
                        {formatCalendarDate(debt.borrowedAt)}
                        {/* Só a 1ª letra minúscula: `toLowerCase()` na frase
                            inteira comia o "R$" do valor dos juros. */}
                        {` · ${lowerFirst(debtInterestLabel(debt, b))}`}
                        {` · total ${formatCurrency(b.total)}`}
                        {parcels.length > 1
                          ? ` · ${parcels.filter((p) => p.status === "PAID").length}/${parcels.length} parcelas pagas`
                          : ""}
                        {due
                          ? ` · ${parcels.length > 1 ? "próxima" : "pagar até"} ${formatCalendarDate(due)}`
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
                            installments={openInstallments(parcels)}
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
