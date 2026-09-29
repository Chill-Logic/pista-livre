import Link from "next/link";
import { Button } from "@/components/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/atoms/card";
import { ProposalComposer } from "@/components/organisms/proposal-composer";
import type { SelectOption } from "@/components/molecules/select-field";
import { container } from "@/infra/container";
import { COMPANY } from "@/infra/config/company";

/**
 * Proposta AVULSA: mesmo compositor do lead, sem lead. O destinatário é
 * digitado no próprio formulário e congela na proposta.
 */
export default async function NewStandaloneProposalPage({
  searchParams,
}: {
  searchParams: Promise<{ template?: string }>;
}) {
  const { template: templateId } = await searchParams;
  const templates = await container.proposalTemplates.listActive();

  const header = (
    <div className="flex items-center gap-3">
      <Button asChild variant="link" className="px-0 text-muted-foreground">
        <Link href="/gestao/propostas">← Propostas</Link>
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
                    <Button
                      asChild
                      variant="outline"
                      className="w-full justify-start"
                    >
                      <Link href={`/gestao/propostas/nova?template=${t.id}`}>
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

  // Passo 2: destinatário + termos + prévia + emitir.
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
