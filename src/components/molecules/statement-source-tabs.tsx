import Link from "next/link";
import { cn } from "@/lib/utils";
import { statementSourceLabel } from "@/lib/labels";
import {
  STATEMENT_SOURCES,
  statementSourceSlug,
  type StatementSourceKind,
} from "@/core/statements/statement.entity";

/**
 * Abas de origem do extrato (Asaas / Inter). São LINKS, não estado de cliente:
 * a aba vive na URL, então trocar de aba recarrega aquele extrato no servidor e
 * o link da conferência pode ser compartilhado/recarregado sem perder nada.
 */
export function StatementSourceTabs({
  active,
  inicio,
  fim,
}: {
  active: StatementSourceKind;
  inicio: string;
  fim: string;
}) {
  return (
    <div
      role="tablist"
      className="inline-flex items-center gap-1 rounded-lg border bg-muted/40 p-1"
    >
      {STATEMENT_SOURCES.map((source) => {
        const current = source === active;
        const query = new URLSearchParams({
          fonte: statementSourceSlug(source),
          inicio,
          fim,
        });
        return (
          <Link
            key={source}
            role="tab"
            aria-selected={current}
            href={`/gestao/financeiro/extrato?${query.toString()}`}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              current
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {statementSourceLabel(source)}
          </Link>
        );
      })}
    </div>
  );
}
