"use client";

import type { TooltipProps } from "recharts";

/**
 * Tooltip HTML tematizado (usa tokens do tema — bg-card/border/foreground),
 * então funciona em claro e escuro sem cor fixa. Recharts clona este elemento
 * injetando active/payload/label.
 */
export function ChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
  hideLabel,
}: TooltipProps<number, string> & {
  valueFormatter?: (v: number) => string;
  hideLabel?: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const fmt = (v: number | string | undefined) =>
    valueFormatter && typeof v === "number" ? valueFormatter(v) : String(v ?? "");
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2 text-xs shadow-md">
      {!hideLabel && label != null ? (
        <p className="mb-1 font-medium text-foreground">{label}</p>
      ) : null}
      <ul className="space-y-1">
        {payload.map((p, i) => (
          <li key={i} className="flex items-center gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: p.color ?? p.payload?.color }}
            />
            <span className="text-muted-foreground">{p.name}</span>
            <span className="ml-auto pl-3 font-medium tabular-nums text-foreground">
              {fmt(p.value as number)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
