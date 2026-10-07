import Link from "next/link";
import { Badge } from "@/components/atoms/badge";
import { Button } from "@/components/atoms/button";
import type { CustomerOption } from "@/components/molecules/customer-combobox";
import {
  DebtFormDialog,
  type LenderOption,
  type VehicleOption,
} from "@/components/organisms/debt-form-dialog";
import {
  debtInstallments,
  debtMonthlyCost,
  debtRemainingInstallments,
  lendersLabel,
  nextDueDate,
  type DebtWithBalance,
} from "@/core/debts/debt.entity";
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { formatCalendarDate, formatCurrency } from "@/lib/format";
import { debtKindLabel } from "@/lib/labels";

/**
 * As dívidas atribuídas a um veículo — o financiamento do banco, mas também o
 * empréstimo que pagou um conserto dele. São as MESMAS dívidas do Financeiro
 * (mesma tela de detalhe, mesmo livro de pagamentos); aqui é só o recorte de
 * quem olha a moto.
 *
 * Nem toda dívida de veículo pesa na projeção: quem decide isso é a caixa
 * "entra no custo mensal", e a linha diz qual é o caso de cada uma.
 */
export function VehicleDebts({
  vehicleId,
  debts,
  customers,
  suppliers,
  staff,
  vehicles,
  attachmentCategories,
}: {
  vehicleId: string;
  debts: DebtWithBalance[];
  customers: CustomerOption[];
  suppliers: LenderOption[];
  staff: LenderOption[];
  vehicles: VehicleOption[];
  attachmentCategories: { id: string; name: string }[];
}) {
  const today = todayCalendarInBrasilia();

  return (
    <div className="space-y-3">
      {debts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma dívida registrada para este veículo. O financiamento entra
          aqui: credor, valor, quando começou e em quantas parcelas.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-md border">
          {debts.map((debt) => {
            const b = debt.balance;
            const monthly = debtMonthlyCost(debt, b);
            const remaining = debtRemainingInstallments(debt, b, today);
            const parcels = debtInstallments(debt, b, today);
            const due = nextDueDate(debt, b, today);
            const overdue = !b.settled && due != null && due < today;

            return (
              <li
                key={debt.id}
                className="flex flex-wrap items-start justify-between gap-3 p-3"
              >
                <div className="min-w-0 flex-1">
                  {/* <span>, não <p>: Badge renderiza <div>, e <div> dentro de
                      <p> é HTML inválido — o parser do browser fecha o <p> e a
                      hidratação quebra. */}
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    <Link
                      href={`/gestao/financeiro/debitos/${debt.id}`}
                      className="truncate hover:text-primary"
                    >
                      {lendersLabel(debt.lenders)}
                    </Link>
                    <Badge variant="neutral">{debtKindLabel(debt.kind)}</Badge>
                    {b.settled ? (
                      <Badge variant="success">Quitado</Badge>
                    ) : overdue ? (
                      <Badge variant="destructive">Vencido</Badge>
                    ) : (
                      <Badge variant="warning">Em aberto</Badge>
                    )}
                    {!debt.countsAsCost ? (
                      <Badge variant="warning">Fora do custo</Badge>
                    ) : null}
                  </span>
                  <p className="text-xs text-muted-foreground">
                    {formatCurrency(b.principal)} em{" "}
                    {formatCalendarDate(debt.borrowedAt)}
                    {` · total ${formatCurrency(b.total)}`}
                    {parcels.length > 1
                      ? ` · ${parcels.filter((p) => p.status === "PAID").length}/${parcels.length} parcelas pagas`
                      : ""}
                    {due ? ` · próxima ${formatCalendarDate(due)}` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {debt.countsAsCost && monthly > 0
                      ? `${formatCurrency(monthly)}/mês na projeção${
                          remaining > 0 ? ` · ${remaining}x restante(s)` : ""
                        }`
                      : "Não entra na projeção de custos"}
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
                  <Button asChild variant="ghost" size="sm">
                    <Link href={`/gestao/financeiro/debitos/${debt.id}`}>
                      Abrir
                    </Link>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <DebtFormDialog
        customers={customers}
        suppliers={suppliers}
        staff={staff}
        vehicles={vehicles}
        defaultVehicleId={vehicleId}
        defaultKind="FINANCING"
        triggerLabel="Registrar financiamento"
        categories={attachmentCategories}
      />
    </div>
  );
}
