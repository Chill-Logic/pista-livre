import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { ChargeCard } from "@/components/molecules/charge-card";
import { SettleChargeButton } from "@/components/molecules/settle-charge-button";
import {
  isManualPayment,
  paymentAmounts,
} from "@/core/payments/payment.entity";
import type { OpenCharge } from "@/core/payments/payment.repository";
import { formatCurrency } from "@/lib/format";
import { paymentMethodLabel, paymentPurposeLabel } from "@/lib/labels";

/**
 * A fila de recebimento do dia: o que vence HOJE e ainda está em aberto, com o
 * "dar baixa" na própria linha — o mesmo da locação, mas sem precisar abrir
 * locação por locação para registrar o pix que caiu.
 *
 * Só aparece quando há algo vencendo: num dia sem cobrança o card seria uma
 * caixa vazia ocupando o topo do Financeiro.
 */
export function ChargesDueTodayCard({ charges }: { charges: OpenCharge[] }) {
  if (charges.length === 0) return null;

  const total = charges.reduce(
    (sum, c) => sum + paymentAmounts(c.payment).amount,
    0,
  );

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-1 space-y-0">
        <CardTitle>Vencem hoje</CardTitle>
        <p className="text-xs text-muted-foreground">
          {charges.length} cobrança(s) · {formatCurrency(total)}. Quando o pix
          cair na nossa conta, dê a baixa aqui mesmo — se a cobrança existe no
          Asaas, a baixa vai junto para lá.
        </p>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border rounded-lg border">
          {charges.map(({ payment, customerId, customerName, rentalCode }) => {
            const manual = isManualPayment(payment);
            return (
              <ChargeCard
                key={payment.id}
                title={customerName}
                methodLabel={paymentMethodLabel(payment.method)}
                dueDate={payment.dueDate}
                status={payment.status}
                amounts={paymentAmounts(payment)}
                meta={[
                  paymentPurposeLabel(payment.purpose),
                  rentalCode,
                  manual ? "Fora do Asaas" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                invoiceUrl={payment.invoiceUrl}
                invoiceMode="copy"
                pix={payment.pix}
                actions={
                  <>
                    <SettleChargeButton
                      paymentId={payment.id}
                      rentalId={payment.rentalId}
                      customerId={customerId}
                      amountDue={paymentAmounts(payment).amount}
                      atAsaas={Boolean(payment.externalId)}
                    />
                    {/* O detalhe (anexos, editar, excluir) mora na locação ou
                        na ficha do cliente — aqui é fila de recebimento. */}
                    {payment.rentalId ? (
                      <Button asChild variant="ghost" size="sm">
                        <Link href={`/gestao/locacoes/${payment.rentalId}`}>
                          Abrir
                        </Link>
                      </Button>
                    ) : customerId ? (
                      <Button asChild variant="ghost" size="sm">
                        <Link href={`/gestao/clientes/${customerId}`}>
                          Abrir
                        </Link>
                      </Button>
                    ) : null}
                  </>
                }
              />
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
