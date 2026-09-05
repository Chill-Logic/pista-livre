"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, Trash2, Link2 } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { Input } from "@/components/atoms/input";
import { MoneyInput } from "@/components/molecules/money-input";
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
import { WEEKS_PER_MONTH } from "@/core/rentals/rental.entity";

export interface SimFinancing {
  monthly: number;
  remaining: number;
}

export interface SimVehicle {
  id: string;
  label: string;
  plate: string;
  rented: boolean;
  /** Aluguel real do veículo em R$/semana (da locação ativa / última). */
  weeklyRent: number | null;
  supplierMonthly: number;
  financings: SimFinancing[];
}

interface RealRow {
  id: string;
  active: boolean;
  rent: number;
  maint: number;
  suppliers: number;
  finance: number; // R$/mês (editável; nasce do somatório real)
}

interface ExtraRow {
  key: string;
  label: string;
  active: boolean;
  rent: number;
  maint: number;
  suppliers: number;
  finance: number;
  qty: number;
}

const QUICK = [3, 6, 12, 24];

// --- URL state (base64url JSON so the whole simulation is shareable) ---
function encode(obj: unknown): string {
  const json = JSON.stringify(obj);
  return btoa(unescape(encodeURIComponent(json)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
function decode(s: string): Record<string, unknown> | null {
  try {
    const b = s.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(b))));
  } catch {
    return null;
  }
}

/** Percentage of `part` over `total` ("—" when total is 0). */
function pct(part: number, total: number): string {
  if (!total) return "—";
  return `${Math.round((part / total) * 100)}%`;
}

export function OperationSimulator({
  vehicles,
  defaultWeeklyRent = 450,
  defaultMonthlyMaintenance,
  defaultCompanyMonthly,
  worst,
  initialSim,
}: {
  vehicles: SimVehicle[];
  defaultWeeklyRent?: number;
  defaultMonthlyMaintenance: number;
  defaultCompanyMonthly: number;
  worst: { label: string; plate: string; totalCost: number; months: number } | null;
  initialSim?: string;
}) {
  const parsed = useRef(initialSim ? decode(initialSim) : null).current;
  const baseMaint = Math.round(defaultMonthlyMaintenance);

  const [rent, setRent] = useState<number>((parsed?.r as number) ?? defaultWeeklyRent);
  const [maint, setMaint] = useState<number>((parsed?.m as number) ?? baseMaint);
  const [company, setCompany] = useState<number>(
    (parsed?.c as number) ?? Math.round(defaultCompanyMonthly),
  );
  const [months, setMonths] = useState<number>((parsed?.mo as number) ?? 12);

  const [rows, setRows] = useState<RealRow[]>(() => {
    const ov = (parsed?.rows as Record<string, number[]>) ?? {};
    return vehicles.map((v) => {
      const realFinance = v.financings.reduce((s, f) => s + f.monthly, 0);
      const o = ov[v.id];
      return o
        ? {
            id: v.id,
            active: !!o[0],
            rent: o[1],
            maint: o[2],
            suppliers: o[3],
            finance: o[4] ?? realFinance,
          }
        : {
            id: v.id,
            active: v.rented,
            // O preço real do veículo manda; o default é só p/ quem nunca alugou.
            rent: v.weeklyRent ?? defaultWeeklyRent,
            maint: baseMaint,
            suppliers: v.supplierMonthly,
            finance: realFinance,
          };
    });
  });

  const [extras, setExtras] = useState<ExtraRow[]>(() => {
    const ex = (parsed?.ex as unknown[][]) ?? [];
    return ex.map((e, i) => ({
      key: `x${i}`,
      label: String(e[0] ?? "Veículo adicional"),
      active: !!e[1],
      rent: Number(e[2]) || 0,
      maint: Number(e[3]) || 0,
      suppliers: Number(e[4]) || 0,
      finance: Number(e[5]) || 0,
      qty: Number(e[6]) || 1,
    }));
  });
  const extraSeq = useRef(extras.length);

  function remetrificar() {
    setRows((prev) => prev.map((r) => ({ ...r, rent, maint })));
  }
  function patchRow(id: string, patch: Partial<RealRow>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function addExtra() {
    setExtras((prev) => [
      ...prev,
      {
        key: `x${extraSeq.current++}`,
        label: "Veículo adicional",
        active: true,
        rent,
        maint,
        suppliers: 0,
        finance: 0,
        qty: 1,
      },
    ]);
  }
  function patchExtra(key: string, patch: Partial<ExtraRow>) {
    setExtras((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }
  function removeExtra(key: string) {
    setExtras((prev) => prev.filter((r) => r.key !== key));
  }

  // Aluguel semanal: mês = 4 semanas. Custos mensais: N meses cheios.
  const weeks = months * WEEKS_PER_MONTH;
  const periodMonths = months;

  const result = useMemo(() => {
    // Real fleet rows (qty = 1). Maintenance only when rented; fixed costs always.
    const real = rows.map((r) => {
      const v = vehicles.find((x) => x.id === r.id)!;
      const revenue = r.active ? r.rent * weeks : 0;
      const maintenance = r.active ? r.maint * periodMonths : 0;
      const suppliers = r.suppliers * periodMonths;
      const financing = r.finance * periodMonths;
      const cost = maintenance + suppliers + financing;
      return {
        key: r.id,
        label: v.label,
        plate: v.plate,
        active: r.active,
        rent: r.rent,
        maint: r.maint,
        suppliers: r.suppliers,
        finance: r.finance,
        maintenance,
        suppliersCost: suppliers,
        financing,
        cost,
        result: revenue - cost,
        revenue,
      };
    });
    // Extra (hypothetical) rows with qty.
    const extra = extras.map((r) => {
      const revenue = r.active ? r.rent * weeks * r.qty : 0;
      const maintenance = (r.active ? r.maint * periodMonths : 0) * r.qty;
      const suppliers = r.suppliers * periodMonths * r.qty;
      const financing = r.finance * periodMonths * r.qty;
      const cost = maintenance + suppliers + financing;
      return { ...r, maintenance, suppliersCost: suppliers, financing, cost, revenue, result: revenue - cost };
    });

    const all = [...real, ...extra];
    const faturamento = all.reduce((s, r) => s + r.revenue, 0);
    const manutencao = all.reduce((s, r) => s + r.maintenance, 0);
    const fornecedores = all.reduce((s, r) => s + r.suppliersCost, 0);
    const financiamento = all.reduce((s, r) => s + r.financing, 0);
    const empresa = company * periodMonths;
    const custos = manutencao + fornecedores + financiamento + empresa;
    return {
      real,
      extra,
      faturamento,
      manutencao,
      fornecedores,
      financiamento,
      empresa,
      custos,
      lucro: faturamento - custos,
    };
  }, [rows, extras, vehicles, weeks, periodMonths, company]);

  // Keep the URL in sync so the whole simulation is shareable.
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sim = {
      r: rent,
      m: maint,
      c: company,
      mo: months,
      rows: Object.fromEntries(
        rows.map((r) => [
          r.id,
          [r.active ? 1 : 0, r.rent, r.maint, r.suppliers, r.finance],
        ]),
      ),
      ex: extras.map((e) => [
        e.label,
        e.active ? 1 : 0,
        e.rent,
        e.maint,
        e.suppliers,
        e.finance,
        e.qty,
      ]),
    };
    const url = new URL(window.location.href);
    url.searchParams.set("sim", encode(sim));
    window.history.replaceState(null, "", url.toString());
    setCopied(false);
  }, [rent, maint, company, months, rows, extras]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      /* ignore */
    }
  }

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Projeção de Faturamento, Lucro e Despesas</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Começa com o real: aluguel da locação do veículo e custos
            (fornecedores, financiamentos e overhead). Não usa receita real (sem
            controle de adimplência). Moto não alugada não gera manutenção — só
            os custos fixos.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={copyLink}>
          <Link2 className="mr-1 h-4 w-4" />
          {copied ? "Copiado!" : "Copiar link"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Base de métricas */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Aluguel semanal (R$)</span>
            <MoneyInput value={rent} onChange={setRent} />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Manutenção mensal/moto (R$)</span>
            <MoneyInput value={maint} onChange={setMaint} />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">Fornecedores da empresa (R$/mês)</span>
            <MoneyInput value={company} onChange={setCompany} />
          </label>
        </div>

        {/* Período (quantidade de meses) */}
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-1">
            {QUICK.map((h) => (
              <Button
                key={h}
                type="button"
                size="sm"
                variant={months === h ? "default" : "outline"}
                onClick={() => setMonths(h)}
              >
                {h}m
              </Button>
            ))}
          </div>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">
              Personalizado (meses)
            </span>
            <Input
              type="number"
              min="1"
              step="1"
              value={months}
              onChange={(e) =>
                setMonths(Math.max(1, Math.floor(Number(e.target.value) || 1)))
              }
              className="w-32"
            />
          </label>
          <Button type="button" onClick={remetrificar}>
            Remetrificar
          </Button>
        </div>

        {/* Totais */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border p-4">
            <p className="text-xs text-muted-foreground">Faturamento (aluguel)</p>
            <p className="mt-1 text-2xl font-bold text-primary">{formatCurrency(result.faturamento)}</p>
          </div>
          <div className="rounded-lg border p-4">
            <p className="text-xs text-muted-foreground">Despesas totais</p>
            <p className="mt-1 text-2xl font-bold">{formatCurrency(result.custos)}</p>
          </div>
          <div className="rounded-lg border p-4">
            <p className="text-xs text-muted-foreground">Lucro projetado</p>
            <p className={`mt-1 text-2xl font-bold ${result.lucro >= 0 ? "text-success-foreground" : "text-destructive"}`}>
              {formatCurrency(result.lucro)}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {pct(result.lucro, result.faturamento)} do faturamento
            </p>
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          Despesas: manutenção {formatCurrency(result.manutencao)} · fornecedores{" "}
          {formatCurrency(result.fornecedores)} · financiamento{" "}
          {formatCurrency(result.financiamento)} · empresa {formatCurrency(result.empresa)}.
          {worst
            ? ` Manutenção base: ${worst.plate} gastou ${formatCurrency(worst.totalCost)} em ${worst.months} ${worst.months === 1 ? "mês" : "meses"} = ${formatCurrency(defaultMonthlyMaintenance)}/mês (conservador).`
            : ""}
        </p>

        {/* Frota atual */}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Veículo</TableHead>
                <TableHead className="text-center">Alug.?</TableHead>
                <TableHead className="text-right">Aluguel sem.</TableHead>
                <TableHead className="text-right">Manut./mês</TableHead>
                <TableHead className="text-right">Fornec./mês</TableHead>
                <TableHead className="text-right">Financ./mês</TableHead>
                <TableHead className="text-right">Faturamento</TableHead>
                <TableHead className="text-right">Lucro (margem)</TableHead>
                <TableHead>Participação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.real.map((r) => (
                <TableRow key={r.key}>
                  <TableCell>
                    <span className="font-medium">{r.label}</span>
                    <span className="block font-mono text-xs text-muted-foreground">{r.plate}</span>
                  </TableCell>
                  <TableCell className="text-center">
                    <Checkbox checked={r.active} onChange={(e) => patchRow(r.key, { active: e.target.checked })} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyInput value={r.rent} onChange={(v) => patchRow(r.key, { rent: v })} className="ml-auto h-8 w-28 text-right" />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyInput value={r.maint} onChange={(v) => patchRow(r.key, { maint: v })} className="ml-auto h-8 w-28 text-right" />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyInput value={r.suppliers} onChange={(v) => patchRow(r.key, { suppliers: v })} className="ml-auto h-8 w-28 text-right" />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyInput value={r.finance} onChange={(v) => patchRow(r.key, { finance: v })} className="ml-auto h-8 w-28 text-right" />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatCurrency(r.revenue)}
                  </TableCell>
                  <TableCell className={`text-right font-semibold tabular-nums ${r.result >= 0 ? "text-success-foreground" : "text-destructive"}`}>
                    {formatCurrency(r.result)}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {r.revenue > 0 ? pct(r.result, r.revenue) : "—"}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                    Fat {pct(r.revenue, result.faturamento)} · Desp{" "}
                    {pct(r.cost, result.custos)} · Man{" "}
                    {pct(r.maintenance, result.manutencao)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {/* Veículos adicionais (planejamento) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-muted-foreground">
              Adicionar veículos (planejamento de estoque)
            </h3>
            <Button type="button" variant="outline" size="sm" onClick={addExtra}>
              <Plus className="mr-1 h-4 w-4" /> Adicionar veículo
            </Button>
          </div>
          {extras.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nome</TableHead>
                    <TableHead className="text-center">Alug.?</TableHead>
                    <TableHead className="text-right">Aluguel sem.</TableHead>
                    <TableHead className="text-right">Manut./mês</TableHead>
                    <TableHead className="text-right">Fornec./mês</TableHead>
                    <TableHead className="text-right">Financ./mês</TableHead>
                    <TableHead className="text-center">Qtd.</TableHead>
                    <TableHead className="text-right">Faturamento</TableHead>
                    <TableHead className="text-right">Lucro (margem)</TableHead>
                    <TableHead>Participação</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.extra.map((r) => (
                    <TableRow key={r.key}>
                      <TableCell>
                        <Input value={r.label} onChange={(e) => patchExtra(r.key, { label: e.target.value })} className="h-8 w-36" />
                      </TableCell>
                      <TableCell className="text-center">
                        <Checkbox checked={r.active} onChange={(e) => patchExtra(r.key, { active: e.target.checked })} />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyInput value={r.rent} onChange={(v) => patchExtra(r.key, { rent: v })} className="ml-auto h-8 w-28 text-right" />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyInput value={r.maint} onChange={(v) => patchExtra(r.key, { maint: v })} className="ml-auto h-8 w-28 text-right" />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyInput value={r.suppliers} onChange={(v) => patchExtra(r.key, { suppliers: v })} className="ml-auto h-8 w-28 text-right" />
                      </TableCell>
                      <TableCell className="text-right">
                        <MoneyInput value={r.finance} onChange={(v) => patchExtra(r.key, { finance: v })} className="ml-auto h-8 w-28 text-right" />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-center gap-1">
                          <Button type="button" variant="outline" size="icon" className="h-7 w-7" aria-label="Menos" onClick={() => patchExtra(r.key, { qty: Math.max(0, r.qty - 1) })}>
                            <Minus className="h-3.5 w-3.5" />
                          </Button>
                          <span className="w-6 text-center text-sm tabular-nums">{r.qty}</span>
                          <Button type="button" variant="outline" size="icon" className="h-7 w-7" aria-label="Mais" onClick={() => patchExtra(r.key, { qty: r.qty + 1 })}>
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCurrency(r.revenue)}
                      </TableCell>
                      <TableCell className={`text-right font-semibold tabular-nums ${r.result >= 0 ? "text-success-foreground" : "text-destructive"}`}>
                        {formatCurrency(r.result)}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {r.revenue > 0 ? pct(r.result, r.revenue) : "—"}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        Fat {pct(r.revenue, result.faturamento)} · Desp{" "}
                        {pct(r.cost, result.custos)} · Man{" "}
                        {pct(r.maintenance, result.manutencao)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button type="button" variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" aria-label="Remover" onClick={() => removeExtra(r.key)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nenhum veículo adicional. Use “Adicionar veículo” para simular
              compras.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
