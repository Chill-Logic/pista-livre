import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Badge } from "@/components/atoms/badge";
import { ChargeAttachments } from "@/components/molecules/charge-attachments";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { CustomerDebtDialog } from "@/components/organisms/customer-debt-dialog";
import { CustomerDebtPaymentDialog } from "@/components/organisms/customer-debt-payment-dialog";
import {
  deleteCustomerDebtAction,
  deleteCustomerDebtPaymentAction,
} from "@/app/gestao/clientes/debt-actions";
import type { CustomerDebtsOverview } from "@/core/customer-debts/customer-debt.service";
import type { Document } from "@/core/documents/document.entity";
import { customerDebtOriginLabel } from "@/lib/labels";
import { formatCalendarDate, formatCurrency } from "@/lib/format";

const iso = (d: Date) => new Date(d).toISOString().slice(0, 10);

/**
 * Débitos do cliente com a gente: quanto foi, quanto já pagou (pela parte da
 * diária e à vista), quanto falta e, no ritmo de hoje, quando quita. Os
 * débitos formam uma fila — o mais antigo abate primeiro.
 */
export function CustomerDebtsCard({
  customerId,
  overview,
  docsByDebt,
  categories,
}: {
  customerId: string;
  overview: CustomerDebtsOverview;
  docsByDebt: Map<string, Document[]>;
  categories: { id: string; name: string }[];
}) {
  const { standings, totalBalance, weeklyShare } = overview;

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Débitos</CardTitle>
          <p className="text-sm text-muted-foreground">
            {standings.length
              ? totalBalance > 0
                ? `Falta ${formatCurrency(totalBalance)}${
                    weeklyShare > 0
                      ? ` · abatendo ${formatCurrency(weeklyShare)} por semana pela diária`
                      : " · nenhuma diária separando parte para débitos"
                  }`
                : "Tudo quitado."
              : "O que o cliente deve à locadora (sinistro, avaria, multa…)."}
          </p>
        </div>
        <CustomerDebtDialog customerId={customerId} />
      </CardHeader>
      <CardContent>
        {standings.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum débito.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border">
            {standings.map((s, i) => {
              const paid = s.paidFromRent + s.paidDirect;
              const pct = s.debt.amount > 0 ? Math.min(100, (paid / s.debt.amount) * 100) : 100;
              // Só o primeiro em aberto da fila está abatendo agora.
              const firstOpen = standings.findIndex((x) => x.balance > 0);
              const weeksLeft =
                s.balance > 0 && i === firstOpen && weeklyShare > 0
                  ? Math.ceil(s.balance / weeklyShare)
                  : null;
              return (
                <li key={s.debt.id} className="space-y-2 p-3">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {customerDebtOriginLabel(s.debt.origin)} ·{" "}
                        {formatCalendarDate(s.debt.incurredAt)} ·{" "}
                        {formatCurrency(s.debt.amount)}
                      </p>
                      {s.debt.description ? (
                        <p className="text-xs text-muted-foreground">
                          {s.debt.description}
                        </p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        Pago {formatCurrency(paid)} (diária{" "}
                        {formatCurrency(s.paidFromRent)}
                        {s.paidDirect > 0
                          ? ` · à vista ${formatCurrency(s.paidDirect)}`
                          : ""}
                        ) · abate desde {formatCalendarDate(s.debt.startsAt)}
                        {weeksLeft ? ` · ~${weeksLeft} semana(s) para quitar` : ""}
                      </p>
                    </div>
                    <Badge variant={s.balance > 0 ? "warning" : "success"}>
                      {s.balance > 0
                        ? `Falta ${formatCurrency(s.balance)}`
                        : "Quitado"}
                    </Badge>
                    <CustomerDebtDialog
                      customerId={customerId}
                      debt={{
                        id: s.debt.id,
                        origin: s.debt.origin,
                        description: s.debt.description,
                        amount: s.debt.amount,
                        incurredAt: iso(s.debt.incurredAt),
                        startsAt: iso(s.debt.startsAt),
                        notes: s.debt.notes,
                      }}
                    />
                    <ConfirmActionButton
                      action={deleteCustomerDebtAction}
                      hidden={{ customerId, debtId: s.debt.id }}
                      title="Excluir débito?"
                      description="O débito some, com os anexos e os pagamentos diretos. A parte da diária deixa de abatê-lo."
                    />
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full bg-success-foreground"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {s.payments.length ? (
                    <ul className="space-y-1">
                      {s.payments.map((p) => (
                        <li
                          key={p.id}
                          className="flex items-center gap-2 text-xs text-muted-foreground"
                        >
                          <span className="flex-1">
                            À vista {formatCurrency(p.amount)} em{" "}
                            {formatCalendarDate(p.paidAt)}
                            {p.notes ? ` · ${p.notes}` : ""}
                          </span>
                          <ConfirmActionButton
                            action={deleteCustomerDebtPaymentAction}
                            hidden={{ customerId, paymentId: p.id }}
                            title="Excluir pagamento?"
                            description="O valor volta a faltar no débito."
                          />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2">
                    {s.balance > 0 ? (
                      <CustomerDebtPaymentDialog
                        customerId={customerId}
                        debtId={s.debt.id}
                        balance={s.balance}
                      />
                    ) : null}
                  </div>
                  <ChargeAttachments
                    paymentId={s.debt.id}
                    ownerType="CUSTOMER_DEBT"
                    documents={docsByDebt.get(s.debt.id) ?? []}
                    categories={categories}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
