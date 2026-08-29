"use client";

import { useMemo, useState } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import { Checkbox } from "@/components/atoms/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/atoms/table";
import { formatCurrency } from "@/lib/format";

export interface SimVehicle {
  id: string;
  label: string;
  plate: string;
  rented: boolean;
}

interface Row {
  id: string;
  label: string;
  plate: string;
  active: boolean;
  rent: number; // aluguel semanal
  caucao: number;
}

const QUICK = [3, 6, 12, 24];
const WEEKS_PER_MONTH = 52 / 12;
const DAYS_PER_MONTH = 30.44;

function num(v: string, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Frontend-only projection sandbox. The base metrics seed every vehicle row and
 * the totals; you can then tweak rent/caução per vehicle and pick the horizon by
 * quantity of months or by a date range. Nothing here touches the database — the
 * numbers are your assumptions (we don't track payments yet), while the default
 * maintenance rate comes from the worst vehicle's real spend (conservative).
 */
export function OperationSimulator({
  vehicles,
  defaultWeeklyRent = 450,
  defaultCaucao = 650,
  defaultMonthlyMaintenance,
  worst,
}: {
  vehicles: SimVehicle[];
  defaultWeeklyRent?: number;
  defaultCaucao?: number;
  defaultMonthlyMaintenance: number;
  worst: { label: string; plate: string; totalCost: number; months: number } | null;
}) {
  const [weeklyRent, setWeeklyRent] = useState(defaultWeeklyRent);
  const [caucao, setCaucao] = useState(defaultCaucao);
  const [monthlyMaint, setMonthlyMaint] = useState(
    Math.round(defaultMonthlyMaintenance),
  );
  const [churn, setChurn] = useState(0);
  // Stock planning: hypothetical extra motos (rented at the base rent).
  const [extra, setExtra] = useState(0);

  const [mode, setMode] = useState<"months" | "range">("months");
  const [months, setMonths] = useState(12);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");

  const [rows, setRows] = useState<Row[]>(() =>
    vehicles.map((v) => ({
      id: v.id,
      label: v.label,
      plate: v.plate,
      active: v.rented,
      rent: defaultWeeklyRent,
      caucao: defaultCaucao,
    })),
  );

  // Re-seed every vehicle row from the current base metrics.
  function remetrificar() {
    setRows((prev) =>
      prev.map((r) => ({ ...r, rent: weeklyRent, caucao })),
    );
  }
  function patchRow(id: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  // Horizon in weeks + months (fractional for a date range).
  const { weeks, periodMonths, rangeValid } = useMemo(() => {
    if (mode === "months") {
      return { weeks: months * WEEKS_PER_MONTH, periodMonths: months, rangeValid: true };
    }
    const s = start ? new Date(start) : null;
    const e = end ? new Date(end) : null;
    if (!s || !e || e <= s) {
      return { weeks: 0, periodMonths: 0, rangeValid: false };
    }
    const days = (e.getTime() - s.getTime()) / 86_400_000;
    return { weeks: days / 7, periodMonths: days / DAYS_PER_MONTH, rangeValid: true };
  }, [mode, months, start, end]);

  const result = useMemo(() => {
    const perVehicle = rows.map((r) => {
      const revenue = r.active ? r.rent * weeks : 0;
      const maintenance = monthlyMaint * periodMonths;
      return { ...r, revenue, maintenance, result: revenue - maintenance };
    });
    // Extra (hypothetical) motos: assumed rented at the base rent.
    const extraRevenue = extra * weeklyRent * weeks;
    const totalMotos = rows.length + extra;

    const faturamento =
      perVehicle.reduce((s, r) => s + r.revenue, 0) + extraRevenue;
    const manutencao = monthlyMaint * periodMonths * totalMotos;
    const custodia =
      perVehicle.reduce((s, r) => s + (r.active ? r.caucao : 0), 0) +
      extra * caucao;
    const churnMove = churn * caucao; // entra e sai (líquido zero)
    return {
      perVehicle,
      totalMotos,
      faturamento,
      manutencao,
      lucro: faturamento - manutencao,
      custodia,
      churnMove,
    };
  }, [rows, weeks, periodMonths, monthlyMaint, churn, caucao, extra, weeklyRent]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Simulador de resultado</CardTitle>
        <p className="text-xs text-muted-foreground">
          Projeção por premissas (não usa a receita real, já que ainda não
          registramos adimplência). Preencha a base, ajuste por veículo se quiser
          e clique em “Remetrificar”.
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Base de métricas */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">
              Aluguel semanal (R$)
            </span>
            <Input
              type="number"
              min="0"
              value={weeklyRent}
              onChange={(e) => setWeeklyRent(num(e.target.value))}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Caução (R$)</span>
            <Input
              type="number"
              min="0"
              value={caucao}
              onChange={(e) => setCaucao(num(e.target.value))}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">
              Manutenção mensal/moto (R$)
            </span>
            <Input
              type="number"
              min="0"
              value={monthlyMaint}
              onChange={(e) => setMonthlyMaint(num(e.target.value))}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">
              Churn/turnover no período
            </span>
            <Input
              type="number"
              min="0"
              value={churn}
              onChange={(e) => setChurn(num(e.target.value))}
            />
          </label>
        </div>

        {/* Planejamento de estoque */}
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-muted-foreground">
            Motos adicionais (planejamento de estoque)
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label="Remover moto"
              onClick={() => setExtra((e) => Math.max(0, e - 1))}
            >
              −
            </Button>
            <span className="w-8 text-center font-medium tabular-nums">
              {extra}
            </span>
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label="Adicionar moto"
              onClick={() => setExtra((e) => e + 1)}
            >
              +
            </Button>
          </div>
          <span className="text-xs text-muted-foreground">
            Total simulado: {result.totalMotos} motos
          </span>
        </div>

        {/* Período */}
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-1">
            {QUICK.map((h) => (
              <Button
                key={h}
                type="button"
                size="sm"
                variant={mode === "months" && months === h ? "default" : "outline"}
                onClick={() => {
                  setMode("months");
                  setMonths(h);
                }}
              >
                {h}m
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              variant={mode === "range" ? "default" : "outline"}
              onClick={() => setMode("range")}
            >
              Período
            </Button>
          </div>
          {mode === "range" ? (
            <div className="flex items-end gap-2">
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Início</span>
                <Input
                  type="date"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Fim</span>
                <Input
                  type="date"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
            </div>
          ) : null}
          <Button type="button" onClick={remetrificar}>
            Remetrificar
          </Button>
        </div>

        {!rangeValid ? (
          <p className="text-sm text-destructive">
            Informe um período válido (fim depois do início).
          </p>
        ) : null}

        {/* Totais */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border p-4">
            <p className="text-xs text-muted-foreground">Faturamento (aluguel)</p>
            <p className="mt-1 text-2xl font-bold text-primary">
              {formatCurrency(result.faturamento)}
            </p>
          </div>
          <div className="rounded-lg border p-4">
            <p className="text-xs text-muted-foreground">Manutenção (est.)</p>
            <p className="mt-1 text-2xl font-bold">
              {formatCurrency(result.manutencao)}
            </p>
          </div>
          <div className="rounded-lg border p-4">
            <p className="text-xs text-muted-foreground">Lucro projetado</p>
            <p
              className={`mt-1 text-2xl font-bold ${result.lucro >= 0 ? "text-success-foreground" : "text-destructive"}`}
            >
              {formatCurrency(result.lucro)}
            </p>
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          Caução em custódia: {formatCurrency(result.custodia)} · Movimentação por
          churn ({churn}): +{formatCurrency(result.churnMove)} /{" "}
          −{formatCurrency(result.churnMove)} (líquido R$ 0 — caução é
          reembolsável).
          {worst
            ? ` · Base de manutenção: ${worst.label} · ${worst.plate} gastou ${formatCurrency(worst.totalCost)} em ${worst.months} ${worst.months === 1 ? "mês" : "meses"} = ${formatCurrency(defaultMonthlyMaintenance)}/mês, aplicado às ${result.totalMotos} motos (cenário conservador).`
            : ""}
        </p>

        {/* Resultado por veículo */}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Veículo</TableHead>
                <TableHead className="text-center">Alugado?</TableHead>
                <TableHead className="text-right">Aluguel sem. (R$)</TableHead>
                <TableHead className="text-right">Caução (R$)</TableHead>
                <TableHead className="text-right">Resultado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.perVehicle.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <span className="font-medium">{r.label}</span>
                    <span className="block font-mono text-xs text-muted-foreground">
                      {r.plate}
                    </span>
                  </TableCell>
                  <TableCell className="text-center">
                    <Checkbox
                      checked={r.active}
                      onChange={(e) => patchRow(r.id, { active: e.target.checked })}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <Input
                      type="number"
                      min="0"
                      value={r.rent}
                      onChange={(e) =>
                        patchRow(r.id, { rent: num(e.target.value) })
                      }
                      className="ml-auto h-8 w-24 text-right"
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <Input
                      type="number"
                      min="0"
                      value={r.caucao}
                      onChange={(e) =>
                        patchRow(r.id, { caucao: num(e.target.value) })
                      }
                      className="ml-auto h-8 w-24 text-right"
                    />
                  </TableCell>
                  <TableCell
                    className={`text-right font-semibold tabular-nums ${r.result >= 0 ? "text-success-foreground" : "text-destructive"}`}
                  >
                    {formatCurrency(r.result)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
