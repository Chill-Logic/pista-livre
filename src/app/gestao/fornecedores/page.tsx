import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import { Card } from "@/components/atoms/card";
import { container } from "@/infra/container";
import { formatCurrency } from "@/lib/format";
import { supplierScopeLabel } from "@/lib/labels";

export default async function SuppliersPage() {
  const suppliers = await container.suppliers.list();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Fornecedores</h1>
        <Button asChild>
          <Link href="/gestao/fornecedores/novo">+ Novo fornecedor</Link>
        </Button>
      </div>

      {suppliers.length === 0 ? (
        <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          Nenhum fornecedor cadastrado. Ex.: contador (empresa), seguro/rastreador
          (veículo).
        </p>
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {suppliers.map((s) => (
            <Link
              key={s.id}
              href={`/gestao/fornecedores/${s.id}`}
              className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
            >
              <span className="flex-1 truncate font-medium">{s.name}</span>
              <Badge variant="neutral">{supplierScopeLabel(s.scope)}</Badge>
              <span className="w-28 text-right tabular-nums">
                {formatCurrency(s.monthlyAmount)}/mês
              </span>
              <Badge variant={s.active ? "success" : "neutral"}>
                {s.active ? "Ativo" : "Inativo"}
              </Badge>
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}
