"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  LabelList,
  ResponsiveContainer,
} from "recharts";
import { ChartTooltip } from "./chart-tooltip";
import { CHART_COLORS } from "@/lib/chart";
import { formatCurrency } from "@/lib/format";

export interface HBarDatum {
  label: string;
  value: number;
  /** Texto exibido na ponta da barra (ex.: "R$ 1.200"). */
  display: string;
  color?: string;
}

/**
 * Barras horizontais (ranking / magnitude por item) — rótulo direto no valor na
 * ponta. Altura cresce com a quantidade de itens. Chrome via currentColor.
 */
export function HBarChart({
  data,
  color = CHART_COLORS[0],
  labelWidth = 150,
  format = "number",
}: {
  data: HBarDatum[];
  color?: string;
  labelWidth?: number;
  format?: "currency" | "number";
}) {
  const fmt = format === "currency" ? formatCurrency : (v: number) => String(v);
  const height = Math.max(120, data.length * 38 + 16);
  return (
    <div className="text-muted-foreground" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 2, right: 64, left: 2, bottom: 2 }}
        >
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="label"
            tickLine={false}
            axisLine={false}
            width={labelWidth}
            tick={{ fill: "currentColor", fontSize: 11 }}
          />
          <Tooltip
            cursor={{ fill: "currentColor", fillOpacity: 0.06 }}
            content={<ChartTooltip valueFormatter={fmt} hideLabel />}
          />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={22}>
            {data.map((d, i) => (
              <Cell key={i} fill={d.color ?? color} />
            ))}
            <LabelList
              dataKey="display"
              position="right"
              fill="currentColor"
              fontSize={11}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
