export interface HBarItem {
  label: string;
  value: number;
  /** Bar length driver when different from `value` (e.g. abs of a signed value). */
  magnitude?: number;
  display: string; // formatted value shown at the right
  sublabel?: string;
  color?: string;
}

/** Ranked horizontal bars. `magnitude` drives width; `display` is the shown text. */
export function HBarList({
  items,
  emptyText = "Sem dados.",
}: {
  items: HBarItem[];
  emptyText?: string;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }
  const max = Math.max(1, ...items.map((i) => i.magnitude ?? Math.abs(i.value)));

  return (
    <ul className="space-y-2.5">
      {items.map((i, idx) => {
        const mag = i.magnitude ?? Math.abs(i.value);
        const pct = Math.round((mag / max) * 100);
        return (
          <li key={idx} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 flex-1 truncate">{i.label}</span>
              <span className="shrink-0 font-medium tabular-nums">
                {i.display}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${pct}%`,
                  backgroundColor: i.color ?? "hsl(var(--primary))",
                }}
              />
            </div>
            {i.sublabel ? (
              <p className="text-xs text-muted-foreground">{i.sublabel}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
