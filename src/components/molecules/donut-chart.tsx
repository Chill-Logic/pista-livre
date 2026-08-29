export interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

/** Donut chart (pure SVG) with a centered total and a legend. */
export function DonutChart({
  data,
  size = 168,
  thickness = 22,
  centerLabel,
}: {
  data: DonutSlice[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="shrink-0"
        role="img"
      >
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="hsl(var(--muted))"
            strokeWidth={thickness}
          />
          {total > 0 &&
            data.map((d, i) => {
              const dash = (d.value / total) * c;
              const el = (
                <circle
                  key={i}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={d.color}
                  strokeWidth={thickness}
                  strokeDasharray={`${dash} ${c - dash}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += dash;
              return el;
            })}
        </g>
        <text
          x="50%"
          y="46%"
          textAnchor="middle"
          className="fill-foreground text-2xl font-bold"
        >
          {total}
        </text>
        {centerLabel ? (
          <text
            x="50%"
            y="60%"
            textAnchor="middle"
            className="fill-muted-foreground text-[10px]"
          >
            {centerLabel}
          </text>
        ) : null}
      </svg>

      <ul className="w-full space-y-1.5">
        {data.map((d, i) => (
          <li key={i} className="flex items-center gap-2 text-sm">
            <span
              className="h-3 w-3 shrink-0 rounded-sm"
              style={{ backgroundColor: d.color }}
            />
            <span className="flex-1 truncate text-muted-foreground">
              {d.label}
            </span>
            <span className="font-medium">{d.value}</span>
            <span className="w-10 text-right text-xs text-muted-foreground">
              {total ? Math.round((d.value / total) * 100) : 0}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
