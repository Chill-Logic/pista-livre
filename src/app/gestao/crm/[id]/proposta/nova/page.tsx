import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/atoms/card";
import { ProposalComposer } from "@/components/organisms/proposal-composer";
import type { SelectOption } from "@/components/molecules/select-field";
import { container } from "@/infra/container";
import { COMPANY } from "@/infra/config/company";
import { NotFoundError } from "@/core/shared/errors";

export default async function NewProposalPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ template?: string }>;
}) {
  const { id } = await params;
  const { template: templateId } = await searchParams;

  try {
    await container.crm.getLead(id); // 404 se não existe
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const templates = await container.proposalTemplates.listActive();

  const header = (
    <div className="flex items-center gap-3">
      <Button asChild variant="link" className="px-0 text-muted-foreground">
        <Link href={`/gestao/crm/${id}`}>← Lead</Link>
      </Button>
      <h1 className="text-2xl font-bold">Emitir proposta de locação</h1>
    </div>
  );

  // Passo 1: escolher o modelo.
  if (!templateId) {
    return (
      <div className="space-y-6">
        {header}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Escolha o modelo</CardTitle>
          </CardHeader>
          <CardContent>
            {templates.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum modelo de proposta ativo. Crie um em{" "}
                <Link
                  href="/gestao/modelos-proposta/novo"
                  className="text-primary underline"
                >
                  Modelos de proposta
                </Link>
                .
              </p>
            ) : (
              <ul className="space-y-2">
                {templates.map((t) => (
                  <li key={t.id}>
                    <Button asChild variant="outline" className="w-full justify-start">
                      <Link href={`/gestao/crm/${id}/proposta/nova?template=${t.id}`}>
                        {t.name}
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // Passo 2: preencher + prévia + emitir.
  const template = await container.proposalTemplates.getById(templateId);
  const vehicles = await container.vehicles.list({ page: 1, pageSize: 100 });
  const vehicleOptions: SelectOption[] = vehicles.items.map((v) => ({
    value: v.id,
    label: `${v.brand.name} ${v.model.name} · ${v.plate}`,
  }));

  return (
    <div className="space-y-6">
      {header}
      <Card>
        <CardContent className="pt-6">
          <ProposalComposer
            leadId={id}
            templateId={template.id}
            clauses={template.clauses}
            vehicleOptions={vehicleOptions}
            companyLegalName={COMPANY.legalName}
            aiEnabled={container.contractAssistant.enabled}
          />
        </CardContent>
      </Card>
    </div>
  );
}
