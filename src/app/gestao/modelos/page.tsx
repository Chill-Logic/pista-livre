import Link from "next/link";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { InspectionPolicyForm } from "@/components/organisms/inspection-policy-form";
import { container } from "@/infra/container";

/**
 * Unified "Modelos": rental (contract) templates + inspection templates
 * (requirements per vehicle type) and the inspection cadence policy. Detail and
 * edit screens still live under /gestao/modelos-contrato/* and
 * /gestao/modelos-vistoria/*.
 */
export default async function ModelosPage() {
  const [templates, proposalTemplates, types, policy] = await Promise.all([
    container.contractTemplates.list(),
    container.proposalTemplates.list(),
    container.vehicleTypes.list(),
    container.inspectionPolicy.get(),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Modelos</h1>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>Modelos de locação (contrato)</CardTitle>
          <Button asChild size="sm">
            <Link href="/gestao/modelos-contrato/novo">+ Novo modelo</Link>
          </Button>
        </CardHeader>
        <CardContent>
          {templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum modelo cadastrado ainda.
            </p>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-lg border">
              {templates.map((t) => (
                <li key={t.id}>
                  <Link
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
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>Modelos de proposta (minuta)</CardTitle>
          <Button asChild size="sm">
            <Link href="/gestao/modelos-proposta/novo">+ Novo modelo</Link>
          </Button>
        </CardHeader>
        <CardContent>
          {proposalTemplates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum modelo de proposta ainda.
            </p>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-lg border">
              {proposalTemplates.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/gestao/modelos-proposta/${t.id}`}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                  >
                    <span className="flex-1 font-medium">{t.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {t.clauses.length} cláusula
                      {t.clauses.length === 1 ? "" : "s"} · v{t.version}
                    </span>
                    <Badge variant={t.active ? "success" : "neutral"}>
                      {t.active ? "Ativo" : "Inativo"}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Modelos de vistoria — requisitos por tipo</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border">
            {types.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/gestao/modelos-vistoria/${t.id}`}
                  className="flex items-center justify-between px-4 py-3 transition-colors hover:bg-muted/50"
                >
                  <span className="font-medium">{t.name}</span>
                  <span className="text-xs text-muted-foreground">
                    Configurar →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cadência (política de vistorias)</CardTitle>
        </CardHeader>
        <CardContent>
          <InspectionPolicyForm policy={policy} />
        </CardContent>
      </Card>
    </div>
  );
}
