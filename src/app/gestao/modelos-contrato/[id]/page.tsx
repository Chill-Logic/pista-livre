import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { Card, CardContent } from "@/components/atoms/card";
import { ContractTemplateForm } from "@/components/organisms/contract-template-form";
import { DeleteTemplateButton } from "@/components/molecules/delete-template-button";
import { container } from "@/infra/container";
import { NotFoundError } from "@/core/shared/errors";
import type { ContractTemplate } from "@/core/contracts/contract.entity";
import { updateTemplateAction } from "../actions";

export default async function EditContractTemplatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let template: ContractTemplate;
  try {
    template = await container.contractTemplates.getById(id);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const catalog = container.contracts.describeVariables();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="link" className="px-0 text-muted-foreground">
            <Link href="/gestao/modelos">← Modelos</Link>
          </Button>
          <h1 className="text-2xl font-bold">{template.name}</h1>
        </div>
        <DeleteTemplateButton
          templateId={template.id}
          templateName={template.name}
        />
      </div>

      <Card>
        <CardContent className="pt-6">
          <ContractTemplateForm
            action={updateTemplateAction}
            template={template}
            catalog={catalog}
            submitLabel="Salvar alterações"
          />
        </CardContent>
      </Card>
    </div>
  );
}
