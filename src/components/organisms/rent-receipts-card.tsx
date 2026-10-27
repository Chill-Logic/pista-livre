import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { RegisterReceiptDialog } from "@/components/organisms/register-receipt-dialog";
import { deleteRentReceiptAction } from "@/app/gestao/locacoes/actions";
import type { RentReceipt } from "@/core/rentals/rent-receipt.entity";
import { formatCalendarDate, formatCurrency } from "@/lib/format";

/**
 * Pix que caíram na nossa conta para esta locação, como no extrato do banco.
 * A baixa nas cobranças é derivada deles; excluir um pix desfaz o que ele
 * pagava.
 */
export function RentReceiptsCard({
  rentalId,
  receipts,
  credit,
}: {
  rentalId: string;
  receipts: RentReceipt[];
  credit: number;
}) {
  const total = receipts.reduce((s, r) => s + r.amount, 0);
  // O mais recente no topo, como a lista de cobranças.
  const rows = [...receipts].reverse();

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Pix recebidos</CardTitle>
          <p className="text-sm text-muted-foreground">
            Fora do Asaas. Cada pix paga o aluguel em aberto, do mais antigo
            para a frente.
          </p>
        </div>
        <RegisterReceiptDialog rentalId={rentalId} />
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum pix registrado nesta locação.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {formatCurrency(r.amount)}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {formatCalendarDate(r.receivedAt)}
                    {r.notes ? ` · ${r.notes}` : ""}
                  </p>
                </div>
                <ConfirmActionButton
                  action={deleteRentReceiptAction}
                  hidden={{ receiptId: r.id, rentalId }}
                  title="Excluir pix?"
                  description="As diárias que ele pagava voltam a ficar em aberto. Use quando o pix foi lançado por engano."
                />
              </li>
            ))}
          </ul>
        )}
        {rows.length ? (
          <p className="text-xs text-muted-foreground">
            {rows.length} pix · {formatCurrency(total)}
            {credit > 0
              ? ` · ${formatCurrency(credit)} de crédito (paga a próxima cobrança)`
              : ""}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
