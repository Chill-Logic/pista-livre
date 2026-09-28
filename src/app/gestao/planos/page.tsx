import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import { Card } from "@/components/atoms/card";
import { container } from "@/infra/container";
import { planPriceLabel, planTermsLabel } from "@/lib/plan-view";

export default async function PlansPage() {
  const plans = await container.plans.listAll();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Planos</h1>
          <p className="text-sm text-muted-foreground">
            O cardápio que o cliente vê no questionário. Mudar o valor aqui muda
            o que é apresentado — sem depender de deploy.
          </p>
        </div>
        <Button asChild>
          <Link href="/gestao/planos/novo">+ Novo plano</Link>
        </Button>
      </div>

      {plans.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          Nenhum plano cadastrado. Cadastre os planos que vocês oferecem (ex.:
          flexível semanal, 12 meses, com opção de aquisição) para que o
          questionário público possa apresentá-los.
        </p>
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {plans.map((p) => (
            <Link
              key={p.id}
              href={`/gestao/planos/${p.id}`}
              className="flex flex-wrap items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{p.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {planTermsLabel(p)}
                </p>
              </div>
              <span className="tabular-nums">{planPriceLabel(p)}</span>
              <Badge variant={p.active ? "success" : "neutral"}>
                {p.active ? "Ativo" : "Inativo"}
              </Badge>
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}
