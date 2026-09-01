"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { ChartTooltip } from "./chart-tooltip";
import { formatCurrency } from "@/lib/format";

export interface BarSeries {
  key: string;
  name: string;
  color: string;
}

/** format é STRING (serializável server→client); a função vira interna. */
function compactBRL(v: number): string {
  if (Math.abs(v) >= 1000) return `R$ ${(v / 1000).toFixed(1).replace(".", ",")}k`;
  return `R$ ${Math.round(v)}`;
}

/**
 * Barras verticais por categoria (uma ou mais séries agrupadas) — mudança ao
 * longo do tempo / comparação. Grid recessivo e eixos herdam a cor do tema via
 * currentColor; pontas arredondadas 4px; animação nativa.
 */
export function BarSeriesChart({
  data,
  series,
  xKey = "label",
  height = 260,
  format = "number",
}: {
  data: Record<string, string | number>[];
  series: BarSeries[];
  xKey?: string;
  height?: number;
  format?: "currency" | "number";
}) {
  const tooltipFmt =
    format === "currency" ? formatCurrency : (v: number) => String(v);
  const axisFmt =
    format === "currency" ? compactBRL : (v: number) => String(v);
  return (
    <div className="text-muted-foreground" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid
            vertical={false}
            stroke="currentColor"
            strokeOpacity={0.12}
          />
          <XAxis
            dataKey={xKey}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "currentColor", fontSize: 11 }}
            dy={4}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={48}
            tick={{ fill: "currentColor", fontSize: 11 }}
            tickFormatter={axisFmt}
          />
          <Tooltip
            cursor={{ fill: "currentColor", fillOpacity: 0.06 }}
            content={<ChartTooltip valueFormatter={tooltipFmt} />}
          />
          {series.length > 1 ? (
            <Legend
              iconType="circle"
              iconSize={8}
              formatter={(value) => (
                <span className="text-xs text-muted-foreground">{value}</span>
              )}
            />
          ) : null}
          {series.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.name}
              fill={s.color}
              radius={[4, 4, 0, 0]}
              maxBarSize={44}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
