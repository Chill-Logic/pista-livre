import Link from "next/link";
import { Wrench } from "lucide-react";
import { Badge } from "@/components/atoms/badge";

export interface MaintenanceRow {
  id: string;
  href: string;
  typeLabel: string;
  dateLabel: string;
  services: string; // pre-joined labels
  cost: string | null;
  extra: string | null; // km / provider line
  subtitle: string | null; // vehicle + plate (global list) or null
  inRental: boolean;
}

/** Presentational maintenance list (server component). Rows resolved upstream. */
export function MaintenanceList({ items }: { items: MaintenanceRow[] }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border">
      {items.map((m) => (
        <li key={m.id}>
          <Link
            href={m.href}
            className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
          >
            <Wrench className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{m.dateLabel}</span>
                <Badge variant="neutral">{m.typeLabel}</Badge>
                {m.inRental ? <Badge variant="success">Locação</Badge> : null}
              </div>
              {m.subtitle ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {m.subtitle}
                </p>
              ) : null}
              {m.services ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {m.services}
                </p>
              ) : null}
              {m.extra ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {m.extra}
                </p>
              ) : null}
            </div>
            {m.cost ? (
              <span className="shrink-0 text-sm font-semibold text-primary">
                {m.cost}
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
