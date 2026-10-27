import { Badge } from "@/components/atoms/badge";
import { formatCalendarDate } from "@/lib/format";

/**
 * Dia abonado intercalado na lista de cobranças da locação. Ele não é cobrança
 * (não tem valor nem baixa), mas sem ele a linha do tempo da diária fica com um
 * buraco que ninguém explica — quem concilia não sabe se o dia faltou ou foi
 * abonado. Gerenciar continua no diálogo de dias abonados.
 */
export function WaivedDayRow({
  date,
  reason,
}: {
  /** Data de calendário yyyy-mm-dd. */
  date: string;
  reason: string | null;
}) {
  return (
    <li className="flex items-center gap-3 bg-muted/40 p-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-muted-foreground">
          Dia abonado · {formatCalendarDate(`${date}T00:00:00Z`)}
        </p>
        <p className="text-xs text-muted-foreground">
          {reason ? reason : "Sem cobrança neste dia"}
        </p>
      </div>
      <Badge variant="outline">Abonado</Badge>
    </li>
  );
}
