"use client";

import { useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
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

export interface SimFinancing {
  monthly: number;
  remaining: number; // parcelas restantes
}

export interface SimVehicle {
  id: string;
  label: string;
  plate: string;
  rented: boolean;
  supplierMonthly: number; // fornecedores do veículo (real)
  financings: SimFinancing[]; // financiamentos ativos (real)
}

interface Row {
  id: string;
  label: string;
  plate: string;
  active: boolean;
  rent: number;
  qty: number;
  suppliers: number; // editável (nasce do real)
  financings: SimFinancing[]; // do real (edita-se na tela do veículo)
}

const QUICK = [3, 6, 12, 24];
const WEEKS_PER_MONTH = 4; // aluguel semanal: mês = 4 semanas
const DAYS_PER_MONTH = 30.44;

function num(v: string, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * Frontend-only projection sandbox. Rows START seeded from real data — vehicle
 * suppliers, active financings and the company overhead all come from the DB —
 * and you tweak the assumptions (rent, qty, suppliers) for what-if. Financing
 * respects each installment's remaining term (it ends inside the horizon).
 * Caução is left out (refundable — not revenue). Real revenue isn't used (we
 * don't track payments yet).
 */
export function OperationSimulator({
  vehicles,
  defaultWeeklyRent = 450,
  defaultMonthlyMaintenance,
  defaultCompanyMonthly,
  worst,
}: {
  vehicles: SimVehicle[];
  defaultWeeklyRent?: number;
  defaultMonthlyMaintenance: number;
  defaultCompanyMonthly: number;
  worst: { label: string; plate: string; totalCost: number; months: number } | null;
}) {
  const [weeklyRent, setWeeklyRent] = useState(defaultWeeklyRent);
  const [monthlyMaint, setMonthlyMaint] = useState(
    Math.round(defaultMonthlyMaintenance),
  );
  const [companyMonthly, setCompanyMonthly] = useState(
    Math.round(defaultCompanyMonthly),
  );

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
      qty: 1,
      suppliers: v.supplierMonthly,
      financings: v.financings,
    })),
  );

  // Re-seed rent from the base metric (suppliers/financings keep the real value).
  function remetrificar() {
    setRows((prev) => prev.map((r) => ({ ...r, rent: weeklyRent })));
  }
  function patchRow(id: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  const { weeks, periodMonths, rangeValid } = useMemo(() => {
    if (mode === "months") {
      return { weeks: months * WEEKS_PER_MONTH, periodMonths: months, rangeValid: true };
    }
    const s = start ? new Date(start) : null;
    const e = end ? new Date(end) : null;
    if (!s || !e || e <= s) return { weeks: 0, periodMonths: 0, rangeValid: false };
    const days = (e.getTime() - s.getTime()) / 86_400_000;
    return {
      weeks: Math.floor(days / 7),
      periodMonths: days / DAYS_PER_MONTH,
      rangeValid: true,
    };
  }, [mode, months, start, end]);

  const result = useMemo(() => {
    const perVehicle = rows.map((r) => {
      const revenue = r.active ? r.rent * weeks * r.qty : 0;
      const maintenance = monthlyMaint * periodMonths * r.qty;
      const suppliers = r.suppliers * periodMonths * r.qty;
      // Financing respects each installment's remaining term.
      const financingMonthly = r.financings.reduce((s, f) => s + f.monthly, 0);
      const financing =
        r.financings.reduce(
          (s, f) => s + f.monthly * Math.min(periodMonths, f.remaining),
          0,
        ) * r.qty;
      const cost = maintenance + suppliers + financing;
      return {
        ...r,
        revenue,
        maintenance,
        suppliers,
        financing,
        financingMonthly,
        result: revenue - cost,
      };
    });
    const totalMotos = rows.reduce((s, r) => s + r.qty, 0);
    const faturamento = perVehicle.reduce((s, r) => s + r.revenue, 0);
    const manutencao = perVehicle.reduce((s, r) => s + r.maintenance, 0);
    const fornecedoresVeiculo = perVehicle.reduce((s, r) => s + r.suppliers, 0);
    const financiamento = perVehicle.reduce((s, r) => s + r.financing, 0);
    const empresa = companyMonthly * periodMonths;
    const custos = manutencao + fornecedoresVeiculo + financiamento + empresa;
    return {
      perVehicle,
      totalMotos,
      faturamento,
      manutencao,
      fornecedoresVeiculo,
      financiamento,
      empresa,
      custos,
      lucro: faturamento - custos,
    };
  }, [rows, weeks, periodMonths, monthlyMaint, companyMonthly]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Simulador de resultado</CardTitle>
        <p className="text-xs text-muted-foreground">
          Começa com os custos reais (fornecedores, financiamentos e overhead da
          empresa) e você simula as premissas de receita. Não usa receita real
          (sem controle de adimplência); caução fica de fora (reembolsável).
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Base de métricas */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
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
              Fornecedores da empresa (R$/mês)
            </span>
            <Input
              type="number"
              min="0"
              value={companyMonthly}
              onChange={(e) => setCompanyMonthly(num(e.target.value))}
            />
          </label>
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
            <p className="text-xs text-muted-foreground">Custos totais</p>
            <p className="mt-1 text-2xl font-bold">
              {formatCurrency(result.custos)}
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
          Custos: manutenção {formatCurrency(result.manutencao)} · fornecedores
          (veículo) {formatCurrency(result.fornecedoresVeiculo)} · financiamento{" "}
          {formatCurrency(result.financiamento)} · empresa{" "}
          {formatCurrency(result.empresa)}. {result.totalMotos} motos simuladas.
          {worst
            ? ` Manutenção: ${worst.plate} gastou ${formatCurrency(worst.totalCost)} em ${worst.months} ${worst.months === 1 ? "mês" : "meses"} = ${formatCurrency(defaultMonthlyMaintenance)}/mês por moto (conservador).`
            : ""}
        </p>

        {/* Resultado por veículo */}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Veículo</TableHead>
                <TableHead className="text-center">Alug.?</TableHead>
                <TableHead className="text-right">Aluguel sem.</TableHead>
                <TableHead className="text-center">Qtd.</TableHead>
                <TableHead className="text-right">Fornec./mês</TableHead>
                <TableHead className="text-right">Financ./mês</TableHead>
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
                      onChange={(e) => patchRow(r.id, { rent: num(e.target.value) })}
                      className="ml-auto h-8 w-20 text-right"
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        aria-label="Menos uma unidade"
                        onClick={() =>
                          patchRow(r.id, { qty: Math.max(0, r.qty - 1) })
                        }
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </Button>
                      <span className="w-6 text-center text-sm tabular-nums">
                        {r.qty}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        aria-label="Mais uma unidade"
                        onClick={() => patchRow(r.id, { qty: r.qty + 1 })}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Input
                      type="number"
                      min="0"
                      value={r.suppliers}
                      onChange={(e) =>
                        patchRow(r.id, { suppliers: num(e.target.value) })
                      }
                      className="ml-auto h-8 w-20 text-right"
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatCurrency(r.financingMonthly)}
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
