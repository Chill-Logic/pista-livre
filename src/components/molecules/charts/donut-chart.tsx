"use client";

import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from "recharts";
import { ChartTooltip } from "./chart-tooltip";
import { formatCurrency } from "@/lib/format";

export interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

/**
 * Donut (Recharts) — magnitude por categoria. Gap de 2° entre fatias (mostra a
 * superfície), animação nativa, legenda com rótulo (identidade nunca só na cor).
 * Rótulo central sobreposto (total). Chrome herda a cor do tema via currentColor.
 */
export function DonutChart({
  data,
  centerLabel,
  height = 236,
  format = "number",
}: {
  data: DonutSlice[];
  centerLabel?: string;
  height?: number;
  format?: "currency" | "number";
}) {
  const fmt = format === "currency" ? formatCurrency : (v: number) => String(v);
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="relative text-muted-foreground" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="label"
            innerRadius="62%"
            outerRadius="88%"
            paddingAngle={2}
            stroke="none"
            startAngle={90}
            endAngle={-270}
          >
            {data.map((d, i) => (
              <Cell key={i} fill={d.color} />
            ))}
          </Pie>
          <Tooltip
            content={<ChartTooltip valueFormatter={fmt} hideLabel />}
          />
          <Legend
            iconType="circle"
            iconSize={8}
            formatter={(value) => (
              <span className="text-xs text-muted-foreground">{value}</span>
            )}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center justify-center"
        style={{ height: height - 40 }}
      >
        <span className="text-2xl font-bold text-foreground tabular-nums">
          {fmt(total)}
        </span>
        {centerLabel ? (
          <span className="text-xs text-muted-foreground">{centerLabel}</span>
        ) : null}
      </div>
    </div>
  );
}
