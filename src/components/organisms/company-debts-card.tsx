import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Badge } from "@/components/atoms/badge";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { ChargeAttachments } from "@/components/molecules/charge-attachments";
import {
  DebtFormDialog,
  type LenderOption,
} from "@/components/organisms/debt-form-dialog";
import { DebtPaymentDialog } from "@/components/organisms/debt-payment-dialog";
import type { CustomerOption } from "@/components/molecules/customer-combobox";
import type { DebtWithBalance, DebtsSummary } from "@/core/debts/debt.entity";
import type { Document } from "@/core/documents/document.entity";
import { formatCurrency, formatCalendarDate } from "@/lib/format";
import { debtLenderTypeLabel } from "@/lib/labels";
import {
  deleteDebtAction,
  deleteDebtPaymentAction,
} from "@/app/gestao/financeiro/debt-actions";

/** "1.5" → "1,5": o % também fala português. */
function formatPercent(value: number): string {
  return String(value).replace(".", ",");
}

/** YYYY-MM-DD para o defaultValue dos inputs de data (datas de calendário, UTC). */
function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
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
  attachments,
  debtAttachments,
  attachmentCategories,
  debtAttachmentCategories,
}: {
  debts: DebtWithBalance[];
  summary: DebtsSummary;
  customers: CustomerOption[];
  suppliers: LenderOption[];
  staff: LenderOption[];
  /** Comprovantes por id de pagamento (DEBT_PAYMENT). */
  attachments: Record<string, Document[]>;
  /** Anexos da própria dívida por id (DEBT: contrato, nota promissória…). */
  debtAttachments: Record<string, Document[]>;
  /** Espécies de anexo do pagamento (Comprovante/Recibo/NF/Outro). */
  attachmentCategories: { id: string; name: string }[];
  /** Espécies de anexo do empréstimo (Comprovante/Contrato/Nota promissória…). */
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
                        {debt.lenderName}
                        <Badge variant="neutral">
                          {debtLenderTypeLabel(debt.lenderType)}
                        </Badge>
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
                      {debt.notes ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {debt.notes}
                        </p>
                      ) : null}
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
                      <div className="flex items-center gap-1">
                        {b.settled ? null : (
                          <DebtPaymentDialog
                            debtId={debt.id}
                            lenderName={debt.lenderName}
                            outstanding={b.outstanding}
                            categories={attachmentCategories}
                          />
                        )}
                        <DebtFormDialog
                          customers={customers}
                          suppliers={suppliers}
                          staff={staff}
                          debt={{
                            id: debt.id,
                            lenderType: debt.lenderType,
                            lenderCustomerId: debt.lenderCustomerId,
                            lenderSupplierId: debt.lenderSupplierId,
                            lenderUserId: debt.lenderUserId,
                            lenderName: debt.lenderName,
                            principal: debt.principal,
                            interestPercent: debt.interestPercent,
                            interestPeriod: debt.interestPeriod,
                            borrowedAt: isoDate(debt.borrowedAt),
                            dueDate: debt.dueDate ? isoDate(debt.dueDate) : null,
                            notes: debt.notes,
                          }}
                        />
                        <ConfirmActionButton
                          action={deleteDebtAction}
                          hidden={{ id: debt.id }}
                          title="Excluir este empréstimo?"
                          description={`Apaga a dívida com ${debt.lenderName}, os ${debt.payments.length} pagamento(s) lançados e todos os anexos. Não pode ser desfeito.`}
                        />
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

                  {/* Anexos do empréstimo em si (contrato, nota promissória,
                      comprovante do dinheiro entrando). */}
                  <ChargeAttachments
                    ownerType="DEBT"
                    paymentId={debt.id}
                    documents={debtAttachments[debt.id] ?? []}
                    categories={debtAttachmentCategories}
                  />

                  {debt.payments.length > 0 ? (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-muted-foreground">
                        {debt.payments.length} pagamento(s) ·{" "}
                        {formatCurrency(b.paid)} devolvido(s)
                      </summary>
                      <ul className="mt-2 divide-y divide-border rounded-md border">
                        {debt.payments.map((p) => (
                          <li key={p.id} className="px-3 py-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="min-w-0">
                                <span className="font-medium tabular-nums">
                                  {formatCurrency(p.amount)}
                                </span>
                                <span className="text-muted-foreground">
                                  {" · "}
                                  {formatCalendarDate(p.paidAt)}
                                  {p.notes ? ` · ${p.notes}` : ""}
                                </span>
                              </span>
                              <ConfirmActionButton
                                action={deleteDebtPaymentAction}
                                hidden={{ paymentId: p.id }}
                                title="Excluir este pagamento?"
                                description={`O saldo da dívida volta a incluir ${formatCurrency(p.amount)}. Os comprovantes anexados saem junto.`}
                              />
                            </div>
                            {/* Comprovante costuma chegar depois do dinheiro —
                                anexar segue liberado mesmo com a dívida quitada. */}
                            <ChargeAttachments
                              ownerType="DEBT_PAYMENT"
                              paymentId={p.id}
                              documents={attachments[p.id] ?? []}
                              categories={attachmentCategories}
                            />
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Nenhum pagamento lançado ainda.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
