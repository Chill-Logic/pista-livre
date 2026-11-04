import Link from "next/link";
import { Download } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/atoms/card";
import {
  CLOSES,
  closingLegend,
  cycleDueLabel,
  cyclePaymentLines,
  cycleRangeLabel,
  cycleStateLabel,
  statementTotals,
  totalsStateLabel,
  type RentStatementReportModel,
} from "@/core/rentals/rent-statement-report.html";
import type {
  StatementCycleState,
  StatementDay,
  StatementMode,
} from "@/core/rentals/rent-statement";
import { Badge, type BadgeProps } from "@/components/atoms/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";
import { cn } from "@/lib/utils";
import { formatCalendarDate, formatCurrency } from "@/lib/format";

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];

/** Mesmas marcas e cores do PDF, para a tela e o arquivo dizerem o mesmo. */
const MARK: Record<StatementDay["state"], string> = {
  PAID: "✓",
  PARTIAL: "◐",
  OPEN: "✗",
  WAIVED: "–",
  OFF: "",
  UPCOMING: "·",
};
const DAY_CLASS: Record<StatementDay["state"], string> = {
  PAID: "bg-success text-success-foreground",
  PARTIAL: "bg-error text-error-foreground",
  OPEN: "bg-error text-error-foreground",
  WAIVED: "bg-muted text-muted-foreground",
  OFF: "text-muted-foreground/60",
  UPCOMING: "border border-dashed text-muted-foreground",
};
const CYCLE_BADGE: Record<StatementCycleState, BadgeProps["variant"]> = {
  PAID: "success",
  PARTIAL: "warning",
  OPEN: "destructive",
  WAIVED: "neutral",
  UPCOMING: "neutral",
};

const LEGEND: [StatementDay["state"], string][] = [
  ["PAID", "Pago"],
  ["WAIVED", "Abonado"],
  ["PARTIAL", "Pago em parte"],
  ["OPEN", "Falta pagar"],
  ["UPCOMING", "Ainda não venceu"],
];

export const STATEMENT_MODES: { mode: StatementMode; slug: "saldo" | "dia"; label: string; hint: string }[] = [
  {
    mode: "OLDEST",
    slug: "saldo",
    label: "Saldo devedor",
    hint: "Cada pagamento abate o aluguel mais antigo — o que falta aparece junto, no fim.",
  },
  {
    mode: "BY_DAY",
    slug: "dia",
    label: "Dia a dia",
    hint: "Cada pagamento aparece no dia (ou na semana/mês) a que ele se refere, com a data em que entrou — o calendário mostra onde faltou pagamento.",
  },
];

/** `?modelo=` da URL → modo do extrato (default: saldo devedor). */
export const statementModeFromParam = (value: string | undefined): StatementMode =>
  value === "dia" ? "BY_DAY" : "OLDEST";

function MonthCalendar({ days }: { days: StatementDay[] }) {
  const first = days[0].date;
  const year = first.getUTCFullYear();
  const month = first.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const byDay = new Map(days.map((d) => [d.date.getUTCDate(), d]));

  // Mês inteiro em semanas; dia fora do período fica em branco, e semana sem
  // nenhum dia do período não aparece (igual ao PDF).
  const cells: (StatementDay | null | number)[] = [];
  for (let i = 0; i < new Date(Date.UTC(year, month, 1)).getUTCDay(); i += 1) cells.push(null);
  for (let n = 1; n <= lastDay; n += 1) cells.push(byDay.get(n) ?? n);
  while (cells.length % 7) cells.push(null);
  const weeks: (StatementDay | null | number)[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const week = cells.slice(i, i + 7);
    if (week.some((c) => c !== null && typeof c !== "number")) weeks.push(week);
  }

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold uppercase tracking-wide">
        {MONTHS[month]} {year}
      </h3>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((w, i) => (
          <span key={i} className="text-xs text-muted-foreground">
            {w}
          </span>
        ))}
        {weeks.flat().map((cell, i) => {
          if (cell === null || typeof cell === "number") return <span key={i} />;
          const status =
            cell.state === "PARTIAL" || cell.state === "OPEN"
              ? `Falta ${formatCurrency(cell.missing)}`
              : cell.state === "PAID" && cell.paidOn
                ? `Pago em ${formatCalendarDate(cell.paidOn)}`
                : cell.reason;
          const closing = cell.closesCycle ? CLOSES[cell.closesCycle] : null;
          const title = [status, closing].filter(Boolean).join(" · ") || undefined;
          return (
            <div
              key={i}
              title={title}
              className={cn(
                "flex min-h-12 flex-col items-center justify-center rounded-md px-0.5 py-1",
                DAY_CLASS[cell.state],
                // Último dia da semana/mês: contorno forte, para o ciclo ter borda.
                closing && "ring-2 ring-inset ring-foreground/80",
              )}
            >
              <span className="text-sm font-semibold">{cell.date.getUTCDate()}</span>
              {cell.state === "WAIVED" && cell.reason ? (
                <span className="line-clamp-2 break-words text-[10px] leading-tight">
                  {cell.reason}
                </span>
              ) : (
                <span className="text-sm leading-none">{MARK[cell.state]}</span>
              )}
              {closing ? (
                <span className="text-[9px] font-bold leading-tight">{closing}</span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Extrato do aluguel em TELA (gestão e portal do cliente): mesmo modelo do PDF
 * (`RentStatementReportService.buildModel`), então o que se vê é o que se
 * exporta. O modelo (saldo devedor × dia a dia) vive na URL, como abas.
 */
export function RentStatementView({
  model,
  modeHref,
  pdfHref,
}: {
  model: RentStatementReportModel;
  /** Link para o mesmo extrato em outro modelo. */
  modeHref: Record<"saldo" | "dia", string>;
  /** PDF do extrato no modelo atual. */
  pdfHref: string;
}) {
  const s = model.statement;
  const owes = s.balance > 0;
  const byMonth = new Map<string, StatementDay[]>();
  for (const d of s.days) {
    const key = `${d.date.getUTCFullYear()}-${d.date.getUTCMonth()}`;
    byMonth.set(key, [...(byMonth.get(key) ?? []), d]);
  }
  const legend = LEGEND.filter(([state]) => s.days.some((d) => d.state === state));
  const closing = closingLegend(s.days);
  const totals = statementTotals(s);
  const totalsState = totalsStateLabel(s);
  const active = STATEMENT_MODES.find((m) => m.mode === s.mode) ?? STATEMENT_MODES[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          className="inline-flex w-fit items-center gap-1 rounded-lg border bg-muted/40 p-1"
        >
          {STATEMENT_MODES.map((m) => (
            <Link
              key={m.slug}
              role="tab"
              aria-selected={m.mode === s.mode}
              href={modeHref[m.slug]}
              replace
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                m.mode === s.mode
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m.label}
            </Link>
          ))}
        </div>
        <Button asChild variant="outline" size="sm" className="w-fit">
          <a href={pdfHref} target="_blank" rel="noopener noreferrer">
            <Download className="h-4 w-4" />
            Exportar PDF
          </a>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{active.hint}</p>

      <div
        className={cn(
          "rounded-lg p-4",
          owes ? "bg-error text-error-foreground" : "bg-success text-success-foreground",
        )}
      >
        {owes ? (
          <>
            <p className="text-xs font-bold tracking-wide">FALTA PAGAR</p>
            <p className="text-3xl font-bold">{formatCurrency(s.balance)}</p>
            {s.openFrom ? (
              <p className="text-sm">
                {s.mode === "BY_DAY"
                  ? `${s.openDays} ${s.openDays === 1 ? "dia" : "dias"} sem pagamento completo`
                  : `Em aberto desde ${formatCalendarDate(s.openFrom)}`}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className="text-xs font-bold tracking-wide">TUDO EM DIA ✓</p>
            {s.paidThrough ? (
              <p className="text-sm">Pago até {formatCalendarDate(s.paidThrough)}</p>
            ) : null}
            {s.credit > 0 ? (
              <p className="text-sm">Crédito de {formatCurrency(s.credit)}</p>
            ) : null}
          </>
        )}
      </div>
      {s.current ? (
        <p className="text-sm text-muted-foreground">
          Próximo vencimento: {formatCalendarDate(s.current.due)} ·{" "}
          {formatCurrency(s.current.amount)}
        </p>
      ) : null}

      {model.debts.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Débitos</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {model.debts.map((d) => {
              const pct = d.amount > 0 ? Math.min(100, ((d.amount - d.balance) / d.amount) * 100) : 100;
              return (
                <div key={d.label} className="rounded-md border p-3">
                  <p className="font-medium">{d.label}</p>
                  {d.description ? (
                    <p className="text-xs text-muted-foreground">{d.description}</p>
                  ) : null}
                  <p className="mt-1 text-sm">
                    {d.balance > 0
                      ? `Falta ${formatCurrency(d.balance)} de ${formatCurrency(d.amount)}`
                      : "Quitado ✓"}
                  </p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-success-foreground" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="space-y-5 pt-6">
          {[...byMonth.values()].map((days) => (
            <MonthCalendar key={days[0].date.toISOString()} days={days} />
          ))}
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {legend.map(([state, label]) => (
              <span key={state} className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "inline-flex h-5 w-5 items-center justify-center rounded text-xs",
                    DAY_CLASS[state],
                  )}
                >
                  {MARK[state]}
                </span>
                {label}
              </span>
            ))}
            {closing ? (
              <span className="flex items-center gap-1.5">
                <span className="inline-flex h-5 w-5 rounded ring-2 ring-inset ring-foreground/80" />
                {closing}
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {s.cycles.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Vigências e pagamentos</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vigência</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Pagamento</TableHead>
                  <TableHead>Situação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.cycles.map((c) => {
                  const lines = cyclePaymentLines(c, s);
                  return (
                    <TableRow key={c.start.toISOString()}>
                      <TableCell className="align-top">
                        <p className="whitespace-nowrap font-medium">{cycleRangeLabel(c)}</p>
                        <p className="text-xs text-muted-foreground">{cycleDueLabel(c)}</p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right align-top">
                        {c.state === "WAIVED" ? "–" : formatCurrency(c.amount)}
                      </TableCell>
                      <TableCell className="align-top">
                        {lines.length
                          ? lines.map((l, i) => (
                              <div key={i}>
                                <p className="whitespace-nowrap">{l.text}</p>
                                {l.note ? (
                                  <p className="text-xs text-muted-foreground">{l.note}</p>
                                ) : null}
                              </div>
                            ))
                          : <span className="text-muted-foreground">–</span>}
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant={CYCLE_BADGE[c.state]} className="whitespace-nowrap">
                          {cycleStateLabel(c)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {totals.advance ? (
                  <TableRow>
                    <TableCell className="font-medium">Adiantamento</TableCell>
                    <TableCell className="text-right">–</TableCell>
                    <TableCell>{formatCurrency(totals.advance)}</TableCell>
                    <TableCell />
                  </TableRow>
                ) : null}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell>Total</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {formatCurrency(totals.expected)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{formatCurrency(totals.paid)}</TableCell>
                  <TableCell>
                    <Badge variant={CYCLE_BADGE[totalsState.state]} className="whitespace-nowrap">
                      {totalsState.label}
                    </Badge>
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
