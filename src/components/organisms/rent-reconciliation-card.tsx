import Link from "next/link";
import { FileText } from "lucide-react";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { InputField } from "@/components/molecules/input-field";
import { ReconcileFromDialog } from "@/components/molecules/reconcile-from-dialog";
import { WaivedDaysDialog } from "@/components/molecules/waived-days-dialog";
import type { RentReconciliation } from "@/core/rentals/rent-reconciliation";
import type { RentCredit, WaivedDay } from "@/core/rentals/rental.entity";
import { RentCreditsDialog } from "@/components/molecules/rent-credits-dialog";
import { cn } from "@/lib/utils";
import { formatCalendarDate, formatCurrency } from "@/lib/format";

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function Figure({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: string;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn("rounded-md border p-3", className)}>
      <p className="text-xs opacity-80">{label}</p>
      <p className="text-lg font-semibold">{value}</p>
      {hint ? <p className="text-xs opacity-80">{hint}</p> : null}
    </div>
  );
}

/**
 * Conciliação da DIÁRIA: o que era devido (dias que cobram × diária) contra o
 * que foi pago — a diferença é o que importa. O cobrado aparece como apoio.
 * Tudo sem multa/juros.
 */
export function RentReconciliationCard({
  rentalId,
  reconciliation: r,
  waivedDays,
  credits,
  paidThrough,
  period,
  debtPart,
}: {
  rentalId: string;
  reconciliation: RentReconciliation;
  waivedDays: WaivedDay[];
  credits: RentCredit[];
  /** Último dia quitado em sequência (pagamento abatendo o aluguel mais antigo). */
  paidThrough: Date | null;
  /** Filtro de período vindo da URL (`?de=&ate=`, yyyy-mm-dd). */
  period: { from: string; through: string };
  /** Do pago no período, quanto foi parcela de débito do cliente. */
  debtPart: number;
}) {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  // O PDF do cliente sai com a mesma janela que a tela está mostrando.
  const statementQuery = r.filtered
    ? `?${new URLSearchParams({ de: iso(r.from), ate: iso(r.through) })}`
    : "";
  const skippedParts = [
    r.skippedWeekdays ? `${r.skippedWeekdays} dia(s) que não cobram` : null,
    r.waivedDays ? `${r.waivedDays} abonado(s)` : null,
  ].filter(Boolean);
  const settled = Math.abs(r.balance) < 0.01;
  // "20 diárias + 3 semanas": o que entrou no devido, por periodicidade.
  const unitNames: Record<string, [string, string]> = {
    DAILY: ["diária", "diárias"],
    WEEKLY: ["semana", "semanas"],
    MONTHLY: ["mês", "meses"],
    YEARLY: ["ano", "anos"],
  };
  const units =
    Object.entries(r.cyclesByPeriod)
      .filter(([, n]) => (n ?? 0) > 0)
      .map(([p, n]) => `${n} ${unitNames[p]?.[n === 1 ? 0 : 1] ?? p}`)
      .join(" + ") || "nada vencido ainda";

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Conciliação do aluguel</CardTitle>
          <p className="text-sm text-muted-foreground">
            De {formatCalendarDate(r.from)}
            {r.filtered ? "" : r.fromIsManual ? "" : " (1ª cobrança)"} a{" "}
            {formatCalendarDate(r.through)}: <strong>{units}</strong>
            {r.mixedRates
              ? " (cada dia com o valor que valia nele)"
              : ` × ${formatCurrency(r.rate)}`}
            {skippedParts.length ? ` (fora ${skippedParts.join(" e ")})` : ""}.
            Só ciclos já vencidos.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ReconcileFromDialog
            rentalId={rentalId}
            fromISO={r.from.toISOString().slice(0, 10)}
            isManual={r.fromIsManual}
          />
          <WaivedDaysDialog rentalId={rentalId} days={waivedDays} />
          <RentCreditsDialog rentalId={rentalId} credits={credits} />
          <Button asChild variant="outline" size="sm">
            <a
              href={`/api/rentals/${rentalId}/statement${statementQuery}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <FileText className="h-4 w-4" />
              Extrato para o cliente
            </a>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Filtro por período (GET): só estreita a janela da conta. */}
        <form className="flex flex-wrap items-end gap-3">
          <InputField
            label="De"
            name="de"
            type="date"
            defaultValue={period.from || iso(r.from)}
            className="w-auto"
          />
          <InputField
            label="Até"
            name="ate"
            type="date"
            defaultValue={period.through || iso(r.through)}
            className="w-auto"
          />
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
          {r.filtered ? (
            <Button asChild variant="ghost">
              <Link href={`/gestao/locacoes/${rentalId}`}>Período todo</Link>
            </Button>
          ) : null}
        </form>
        <div className="grid gap-3 sm:grid-cols-3">
          <Figure
            label="Devido"
            value={formatCurrency(r.expected)}
            hint={units}
          />
          <Figure
            label="Pago"
            value={formatCurrency(r.paid)}
            hint={
              r.credits > 0
                ? `${r.paidCount} pagamento(s) + ${formatCurrency(r.credits)} em desconto`
                : `${r.paidCount} pagamento(s)`
            }
          />
          <Figure
            label={
              settled ? "Em dia" : r.balance > 0 ? "Falta pagar" : "Pago a mais"
            }
            value={formatCurrency(Math.abs(r.balance))}
            hint={r.credits > 0 ? "Devido − pago − descontos" : "Devido − pago"}
            className={
              settled
                ? undefined
                : r.balance > 0
                  ? "border-transparent bg-warning text-warning-foreground"
                  : "border-transparent bg-success text-success-foreground"
            }
          />
        </div>
        {r.current ? (
          // Ciclo em andamento: ainda não venceu, então não entra no saldo.
          <p className="text-sm text-muted-foreground">
            {capitalize(unitNames[r.current.period]?.[0] ?? "ciclo")} em curso: {formatCurrency(r.current.accrued)} corridos de{" "}
            {formatCurrency(r.current.amount)} · vence{" "}
            {formatCalendarDate(r.current.due)} (fora do saldo)
          </p>
        ) : null}
        {debtPart > 0 ? (
          <p className="text-sm">
            Do pago: aluguel <strong>{formatCurrency(r.paid - debtPart)}</strong>{" "}
            · débito do cliente <strong>{formatCurrency(debtPart)}</strong>
          </p>
        ) : null}
        {paidThrough ? (
          <p className="text-sm">
            Aluguel pago até <strong>{formatCalendarDate(paidThrough)}</strong>
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Cobrado no período: {formatCurrency(r.charged)} em {r.chargedCount}{" "}
          cobrança(s)
          {r.openCount
            ? ` · ${r.openCount} em aberto (${formatCurrency(r.open)})`
            : ""}
          . Cada dia conta com o valor que valia nele (Valores da locação). O
          pagamento abate o aluguel em aberto mais antigo; o que passar de uma
          cobrança é adiantamento — exceto multa/juros de semanal ou mensal pago
          atrasado, que fica fora.
        </p>
      </CardContent>
    </Card>
  );
}
