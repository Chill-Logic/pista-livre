import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { ProposalTemplateForm } from "@/components/organisms/proposal-template-form";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import { updateProposalTemplateAction } from "../actions";

export default async function EditProposalTemplatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let template;
  try {
    template = await container.proposalTemplates.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const catalog = container.proposals.describeVariables();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="link" className="px-0 text-muted-foreground">
          <Link href="/gestao/modelos-proposta">← Modelos de proposta</Link>
        </Button>
        <h1 className="text-2xl font-bold">Editar modelo de proposta</h1>
      </div>
      <Card>
        <CardContent className="pt-6">
          <ProposalTemplateForm
            action={updateProposalTemplateAction}
            catalog={catalog}
            template={template}
            submitLabel="Salvar alterações"
          />
        </CardContent>
      </Card>
    </div>
  );
}
