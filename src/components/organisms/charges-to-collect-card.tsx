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
import { todayCalendarInBrasilia } from "@/core/shared/date";
import { formatCurrency } from "@/lib/format";
import { paymentMethodLabel, paymentPurposeLabel } from "@/lib/labels";

const DAY_MS = 86_400_000;

interface DueDay {
  key: string; // YYYY-MM-DD do vencimento
  daysLate: number; // 0 = vence hoje
  charges: OpenCharge[];
  total: number;
}

/** Agrupa por dia de vencimento, mantendo a ordem do repo (mais recente antes). */
function groupByDueDay(charges: OpenCharge[], today: Date): DueDay[] {
  const days: DueDay[] = [];
  for (const charge of charges) {
    const due = charge.payment.dueDate as Date;
    const key = due.toISOString().slice(0, 10);
    let day = days.at(-1);
    if (day?.key !== key) {
      day = {
        key,
        daysLate: Math.round((today.getTime() - due.getTime()) / DAY_MS),
        charges: [],
        total: 0,
      };
      days.push(day);
    }
    day.charges.push(charge);
    day.total += paymentAmounts(charge.payment).amount;
  }
  return days;
}

/** "Hoje", "Ontem" ou "13 de outubro" (com o ano quando não é o corrente). */
function dueDayLabel(day: DueDay, today: Date): string {
  if (day.daysLate === 0) return "Hoje";
  if (day.daysLate === 1) return "Ontem";
  const due = new Date(`${day.key}T00:00:00Z`);
  return due.toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "long",
    year:
      due.getUTCFullYear() === today.getUTCFullYear() ? undefined : "numeric",
    timeZone: "UTC",
  });
}

/**
 * A fila de recebimento: o que vence HOJE e o que já venceu e segue em aberto,
 * numa linha do tempo por dia de vencimento (hoje no topo, o atraso mais antigo
 * no fim), com o "dar baixa" na própria linha — o mesmo da locação, mas sem
 * precisar abrir locação por locação para registrar o pix que caiu.
 *
 * Só aparece quando há algo a receber: sem cobrança o card seria uma caixa
 * vazia ocupando o topo do Financeiro.
 */
export function ChargesToCollectCard({ charges }: { charges: OpenCharge[] }) {
  if (charges.length === 0) return null;

  // "Hoje" em Brasília, como data de calendário — comparável com `dueDate`.
  const today = todayCalendarInBrasilia();
  const days = groupByDueDay(charges, today);
  const dueToday = days.find((d) => d.daysLate === 0);
  const overdue = days.filter((d) => d.daysLate > 0);
  const overdueCount = overdue.reduce((n, d) => n + d.charges.length, 0);
  const overdueTotal = overdue.reduce((sum, d) => sum + d.total, 0);

  const summary = [
    overdueCount > 0
      ? `${overdueCount} vencida(s) · ${formatCurrency(overdueTotal)}`
      : null,
    dueToday
      ? `${dueToday.charges.length} vence(m) hoje · ${formatCurrency(dueToday.total)}`
      : null,
  ]
    .filter(Boolean)
    .join(" — ");

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-1 space-y-0">
        <CardTitle>A receber</CardTitle>
        <p className="text-xs text-muted-foreground">
          {summary}. Quando o pix cair na nossa conta, dê a baixa aqui mesmo —
          se a cobrança existe no Asaas, a baixa vai junto para lá.
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        {days.map((day) => (
          <section key={day.key} className="space-y-2">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <h3 className="font-semibold uppercase tracking-wide text-muted-foreground">
                {dueDayLabel(day, today)}
              </h3>
              <span className="text-muted-foreground">
                {day.daysLate > 0 ? (
                  <span className="text-destructive">
                    {day.daysLate} dia(s) de atraso ·{" "}
                  </span>
                ) : null}
                {formatCurrency(day.total)}
              </span>
            </div>
            <ul className="divide-y divide-border rounded-lg border">
              {day.charges.map(
                ({ payment, customerId, customerName, rentalCode }) => {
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
                              <Link
                                href={`/gestao/locacoes/${payment.rentalId}`}
                              >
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
                },
              )}
            </ul>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}
