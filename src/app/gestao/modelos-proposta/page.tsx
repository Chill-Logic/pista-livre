import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { Button } from "@/components/atoms/button";
import { Badge } from "@/components/atoms/badge";
import { ConfirmActionButton } from "@/components/molecules/confirm-action-button";
import { container } from "@/infra/container";
import { deleteProposalTemplateAction } from "./actions";

export default async function ProposalTemplatesPage() {
  const templates = await container.proposalTemplates.list();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Modelos de proposta</h1>
          <p className="text-sm text-muted-foreground">
            A minuta enxuta (&quot;Proposta de locação&quot;) apresentada ao lead
            antes do contrato. As cláusulas viram checkbox na emissão.
          </p>
        </div>
        <Button asChild>
          <Link href="/gestao/modelos-proposta/novo">+ Novo modelo</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Modelos ({templates.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {templates.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum modelo ainda. Crie o primeiro acima.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {templates.map((t) => (
                <li
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/gestao/modelos-proposta/${t.id}`}
                      className="font-medium hover:text-primary hover:underline"
                    >
                      {t.name}
                    </Link>
                    {t.active ? (
                      <Badge variant="success">Ativo</Badge>
                    ) : (
                      <Badge variant="neutral">Inativo</Badge>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {t.clauses.length} cláusula
                      {t.clauses.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/gestao/modelos-proposta/${t.id}`}>
                        Editar
                      </Link>
                    </Button>
                    <ConfirmActionButton
                      action={deleteProposalTemplateAction}
                      hidden={{ templateId: t.id }}
                      title="Excluir modelo?"
                      description="Remove o modelo de proposta. As propostas já emitidas mantêm o snapshot."
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
