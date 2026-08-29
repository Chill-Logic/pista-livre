import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import { Card } from "@/components/atoms/card";
import { container } from "@/infra/container";

export default async function ContractTemplatesPage() {
  const templates = await container.contractTemplates.list();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Modelos de contrato</h1>
        <Button asChild>
          <Link href="/gestao/modelos-contrato/novo">+ Novo modelo</Link>
        </Button>
      </div>

      {templates.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          Nenhum modelo cadastrado ainda.
        </p>
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {templates.map((t) => (
            <Link
              key={t.id}
              href={`/gestao/modelos-contrato/${t.id}`}
              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
            >
              <span className="flex-1 font-medium">{t.name}</span>
              <span className="text-xs text-muted-foreground">
                v{t.version}
              </span>
              <Badge variant={t.active ? "success" : "neutral"}>
                {t.active ? "Ativo" : "Inativo"}
              </Badge>
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}
