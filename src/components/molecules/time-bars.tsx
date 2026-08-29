export interface TimeBarsSeries {
  name: string;
  color: string;
}

export interface TimeBarsPoint {
  label: string;
  values: number[]; // one per series
}

/**
 * Vertical grouped bars over time (CSS-based, responsive). Up to a few series.
 * Scrolls horizontally on narrow screens so 12 months stay readable.
 */
export function TimeBars({
  data,
  series,
  formatValue = (n) => String(n),
}: {
  data: TimeBarsPoint[];
  series: TimeBarsSeries[];
  formatValue?: (n: number) => string;
}) {
  const max = Math.max(1, ...data.flatMap((d) => d.values));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-4">
        {series.map((s) => (
          <span
            key={s.name}
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <span
              className="h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: s.color }}
            />
            {s.name}
          </span>
        ))}
      </div>

      <div className="overflow-x-auto">
        <div className="flex min-w-[520px] items-end gap-2">
          {data.map((d, i) => (
            <div key={i} className="flex flex-1 flex-col items-center gap-1">
              <div className="flex h-32 w-full items-end justify-center gap-0.5">
                {d.values.map((v, j) => (
                  <div
                    key={j}
                    title={`${series[j].name}: ${formatValue(v)}`}
                    className="w-2.5 rounded-t-sm transition-all"
                    style={{
                      height: `${(v / max) * 100}%`,
                      minHeight: v > 0 ? 2 : 0,
                      backgroundColor: series[j].color,
                    }}
                  />
                ))}
              </div>
              <span className="whitespace-nowrap text-[10px] text-muted-foreground">
                {d.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
