import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { AddRateSegmentDialog } from "@/components/organisms/add-rate-segment-dialog";
import { removeLastRateSegmentAction } from "@/app/gestao/locacoes/actions";
import type { RateSegment } from "@/core/rentals/rate-segments";
import { formatCalendarDate, formatCurrency } from "@/lib/format";
import { ratePeriodSuffix } from "@/lib/labels";

/**
 * Linha do tempo de valores da locação: cada trecho vale a partir da sua data,
 * com o seu valor e a sua periodicidade, e cada dia é calculado com o que
 * valia nele. Só o último se desfaz.
 */
export function RateSegmentsCard({
  rentalId,
  segments,
  today,
  firstUncovered,
  timing,
  autoBilling,
  debtsSettled,
}: {
  rentalId: string;
  segments: RateSegment[];
  /** yyyy-mm-dd em Brasília. */
  today: string;
  /** yyyy-mm-dd: primeiro dia ainda não coberto pela última cobrança. */
  firstUncovered: string;
  timing: "CYCLE_START" | "CYCLE_END";
  autoBilling: boolean;
  /** O cliente quitou todos os débitos, mas o valor ainda separa parte para eles. */
  debtsSettled: boolean;
}) {
  const current =
    [...segments].reverse().find((s) => s.from <= today) ?? segments[0];
  const last = segments[segments.length - 1];
  // Do mais recente para o mais antigo.
  const rows = [...segments].reverse();

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Valores da locação</CardTitle>
          <p className="text-sm text-muted-foreground">
            Cada dia usa o valor que valia nele — mudar daqui para a frente não
            mexe no que já passou.
          </p>
        </div>
        <AddRateSegmentDialog
          rentalId={rentalId}
          current={current}
          minFrom={last.from}
          today={today}
          firstUncovered={firstUncovered}
          timing={timing}
          autoBilling={autoBilling}
        />
      </CardHeader>
      <CardContent className="space-y-3">
        {debtsSettled && current.debtShare > 0 ? (
          <p className="rounded-md bg-warning p-3 text-sm text-warning-foreground">
            Os débitos do cliente estão quitados, mas o valor ainda separa{" "}
            {formatCurrency(current.debtShare)} por{" "}
            {ratePeriodSuffix(current.debtSharePeriod)} para eles — esse valor está
            contando como aluguel. Ajuste se for o caso.
          </p>
        ) : null}
        <ul className="divide-y divide-border rounded-lg border">
          {rows.map((s) => (
            <li key={s.from} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {formatCurrency(s.rate)} / {ratePeriodSuffix(s.ratePeriod)}
                  {s === current ? " · vigente" : s.from > today ? " · futuro" : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  A partir de {formatCalendarDate(s.from)}
                  {s.debtShare > 0
                    ? ` · ${formatCurrency(s.debtShare)} por ${ratePeriodSuffix(s.debtSharePeriod)} para débitos`
                    : ""}
                </p>
              </div>
              {s === last && segments.length > 1 ? (
                <ConfirmActionButton
                  action={removeLastRateSegmentAction}
                  hidden={{ rentalId }}
                  title="Desfazer este valor?"
                  description="Os dias a partir desta data voltam a usar o valor anterior."
                  confirmLabel="Desfazer"
                />
              ) : null}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
